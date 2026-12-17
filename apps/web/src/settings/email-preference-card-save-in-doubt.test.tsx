// @vitest-environment happy-dom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type EmailPreference,
  type EmailPreferenceCalls,
  EmailPreferenceCard,
} from "./email-preference-card";

const user = userEvent.setup();

afterEach(() => {
  cleanup();
});

const SWITCH = { name: "Dicas para começar" };
const SAVE_FAILED = "Não deu para salvar. Tente novamente.";
const NOT_CONFIRMED = "Não deu para confirmar se foi salvo. Tente novamente.";
const READ_REFUSAL = "Não foi possível carregar as preferências de e-mail.";

const status = (code: string, value: number) =>
  Object.assign(new Error(String(value)), { code, status: value });

const IN_DOUBT = [
  ["sem resposta", () => new TypeError("Failed to fetch")],
  ["500", () => status("INTERNAL_SERVER_ERROR", 500)],
  ["502", () => status("BAD_GATEWAY", 502)],
  ["503", () => status("SERVICE_UNAVAILABLE", 503)],
  ["504", () => status("GATEWAY_TIMEOUT", 504)],
] as const;

const DEFINITE = [
  ["403", () => status("FORBIDDEN", 403)],
  ["409", () => status("CONFLICT", 409)],
] as const;

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, reject, resolve };
}

async function opened(overrides: Partial<EmailPreferenceCalls>) {
  const initial: EmailPreference = { sent: 1, tips: true };
  const read = vi
    .fn<EmailPreferenceCalls["read"]>()
    .mockResolvedValueOnce(initial);
  const calls: EmailPreferenceCalls = {
    read,
    readRefusal: () => READ_REFUSAL,
    setTips: () => Promise.reject(new Error("não configurado")),
    ...overrides,
  };
  render(<EmailPreferenceCard calls={calls} online />);
  const toggle = await screen.findByRole("switch", SWITCH);
  return { read, toggle };
}

describe.each(IN_DOUBT)(
  "salvar as dicas e ficar sem saber: %s",
  (_name, make) => {
    it("o servidor tem a escolha: o interruptor muda, diz Salvo. e nenhum alerta", async () => {
      const { read, toggle } = await opened({
        setTips: () => Promise.reject(make()),
      });
      read.mockResolvedValueOnce({ sent: 1, tips: false });

      await user.click(toggle);

      await screen.findByText("Salvo.");
      expect(toggle.getAttribute("aria-checked")).toBe("false");
      expect(toggle.getAttribute("aria-busy")).toBe("false");
      expect(screen.queryByRole("alert")).toBeNull();
      expect(read).toHaveBeenCalledTimes(2);
      expect(document.activeElement).toBe(toggle);
    });

    it("o servidor tem o estado antigo: fica o estado antigo e a frase de sempre", async () => {
      const { read, toggle } = await opened({
        setTips: () => Promise.reject(make()),
      });
      read.mockResolvedValueOnce({ sent: 1, tips: true });

      await user.click(toggle);

      const alert = await screen.findByRole("alert");
      expect(alert.textContent).toBe(SAVE_FAILED);
      expect(toggle.getAttribute("aria-checked")).toBe("true");
      expect(screen.queryByText("Salvo.")).toBeNull();
      expect(document.activeElement).toBe(toggle);
    });

    it("a releitura falha: frase nova, estado antigo e sem o erro de leitura do cartão", async () => {
      const { read, toggle } = await opened({
        setTips: () => Promise.reject(make()),
      });
      read.mockRejectedValueOnce(new Error("sem rede"));

      await user.click(toggle);

      const alert = await screen.findByRole("alert");
      expect(alert.textContent).toBe(NOT_CONFIRMED);
      expect(screen.getAllByRole("alert")).toHaveLength(1);
      expect(screen.queryByText(READ_REFUSAL)).toBeNull();
      expect(
        screen.queryByRole("button", { name: "Tentar novamente" })
      ).toBeNull();
      expect(toggle.getAttribute("aria-checked")).toBe("true");
      expect(toggle.getAttribute("aria-busy")).toBe("false");
      expect(read).toHaveBeenCalledTimes(2);
      expect(document.activeElement).toBe(toggle);
    });
  }
);

describe.each(DEFINITE)("recusa definitiva: %s", (_name, make) => {
  it("não relê e diz a frase de sempre", async () => {
    const { read, toggle } = await opened({
      setTips: () => Promise.reject(make()),
    });

    await user.click(toggle);

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe(SAVE_FAILED);
    expect(read).toHaveBeenCalledTimes(1);
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    expect(document.activeElement).toBe(toggle);
  });
});

describe("durante a releitura", () => {
  it("o interruptor segue ocupado e dois toques enviam uma vez só", async () => {
    const setTips = vi.fn(() => Promise.reject(status("BAD_GATEWAY", 502)));
    const { read, toggle } = await opened({ setTips });
    const reading = deferred<EmailPreference>();
    read.mockReturnValueOnce(reading.promise);

    await user.click(toggle);
    await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
    expect(toggle.getAttribute("aria-busy")).toBe("true");
    await user.click(toggle);
    expect(setTips).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledTimes(2);

    await act(() => {
      reading.resolve({ sent: 1, tips: false });
      return Promise.resolve();
    });
    await screen.findByText("Salvo.");
    expect(toggle.getAttribute("aria-busy")).toBe("false");
    expect(setTips).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(toggle);
  });

  it("a resposta da releitura de um cartão já desmontado não muda nada", async () => {
    const { read, toggle } = await opened({
      setTips: () => Promise.reject(new TypeError("Failed to fetch")),
    });
    const reading = deferred<EmailPreference>();
    read.mockReturnValueOnce(reading.promise);

    await user.click(toggle);
    await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
    const isCurrent = read.mock.calls[1]?.[0];
    cleanup();

    expect(isCurrent?.()).toBe(false);
    await act(() => {
      reading.resolve({ sent: 1, tips: false });
      return Promise.resolve();
    });
    expect(screen.queryByText("Salvo.")).toBeNull();
    expect(screen.queryByRole("switch", SWITCH)).toBeNull();
  });

  it("a falha de um cartão desmontado antes da resposta não abre releitura", async () => {
    const saving = deferred<EmailPreference>();
    const { read, toggle } = await opened({ setTips: () => saving.promise });

    await user.click(toggle);
    cleanup();
    await act(() => {
      saving.reject(new TypeError("Failed to fetch"));
      return Promise.resolve();
    });

    expect(read).toHaveBeenCalledTimes(1);
  });
});

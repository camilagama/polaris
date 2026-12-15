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
const RETRY = { name: "Tentar novamente" };

afterEach(() => {
  cleanup();
});

function pendingRead() {
  let resolve: (value: EmailPreference) => void = () => undefined;
  const read = vi.fn(
    () =>
      new Promise<EmailPreference>((done) => {
        resolve = done;
      })
  );
  return { read, resolve: (value: EmailPreference) => resolve(value) };
}

function failingThen(read: EmailPreferenceCalls["read"]) {
  const failing = vi
    .fn<EmailPreferenceCalls["read"]>()
    .mockRejectedValueOnce(new Error("falhou"))
    .mockImplementation(read);
  const calls: EmailPreferenceCalls = {
    read: failing,
    readRefusal: () => "Não foi possível carregar as preferências de e-mail.",
    setTips: (on) => Promise.resolve({ sent: 0, tips: on }),
  };
  return { calls, read: failing };
}

describe("o toque em Tentar novamente no cartão Seus e-mails mostra que está lendo", () => {
  it("o botão fica desligado na hora e um segundo toque não abre outra leitura", async () => {
    const pending = pendingRead();
    const { calls, read } = failingThen(pending.read);
    render(<EmailPreferenceCard calls={calls} online />);
    await screen.findByRole("alert");
    const retry = screen.getByRole("button", RETRY);
    expect(retry.getAttribute("aria-disabled")).toBeNull();

    await user.click(retry);

    expect(retry.getAttribute("aria-disabled")).toBe("true");
    expect(retry.getAttribute("aria-busy")).toBe("true");
    await user.click(retry);
    expect(read).toHaveBeenCalledTimes(2);

    await act(() => {
      pending.resolve({ sent: 0, tips: true });
      return Promise.resolve();
    });
    await screen.findByRole("switch", { name: "Dicas para começar" });
  });

  it("três falhas de novo: o erro volta com o botão ligado e o foco nele", async () => {
    const { calls, read } = failingThen(() => Promise.reject(new Error("x")));
    render(<EmailPreferenceCard calls={calls} online />);
    await screen.findByRole("alert");
    const retry = screen.getByRole("button", RETRY);
    retry.focus();

    await user.click(retry);

    await waitFor(() => expect(retry.getAttribute("aria-busy")).toBe("false"));
    expect(read).toHaveBeenCalledTimes(2);
    expect(retry.getAttribute("aria-disabled")).toBeNull();
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(document.activeElement).toBe(retry);
  });

  it("resposta boa: o interruptor aparece e leva o foco que estava no botão", async () => {
    const { calls } = failingThen(() =>
      Promise.resolve({ sent: 0, tips: true })
    );
    render(<EmailPreferenceCard calls={calls} online />);
    await screen.findByRole("alert");
    const retry = screen.getByRole("button", RETRY);
    retry.focus();

    await user.click(retry);

    const toggle = await screen.findByRole("switch", {
      name: "Dicas para começar",
    });
    expect(document.activeElement).toBe(toggle);
  });
});

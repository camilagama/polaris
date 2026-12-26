// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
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

function pendingSave() {
  let resolve: (value: EmailPreference) => void = () => undefined;
  const promise = new Promise<EmailPreference>((done) => {
    resolve = done;
  });
  return {
    answer: (value: EmailPreference) =>
      act(async () => {
        resolve(value);
        await promise;
      }),
    promise,
  };
}

function callsWith(
  overrides: Partial<EmailPreferenceCalls>
): EmailPreferenceCalls {
  return {
    read: () => Promise.resolve({ sent: 0, tips: true }),
    readRefusal: () => "Não foi possível carregar as preferências de e-mail.",
    setTips: (on) => Promise.resolve({ sent: 0, tips: on }),
    ...overrides,
  };
}

describe("o segundo toque no interruptor das dicas", () => {
  it("tira o Salvo. da vez anterior enquanto o servidor não responde", async () => {
    const second = pendingSave();
    const setTips = vi
      .fn<EmailPreferenceCalls["setTips"]>()
      .mockResolvedValueOnce({ sent: 0, tips: false })
      .mockReturnValueOnce(second.promise);
    render(<EmailPreferenceCard calls={callsWith({ setTips })} online />);
    const toggle = await screen.findByRole("switch", SWITCH);
    await user.click(toggle);
    await screen.findByText("Salvo.");

    await user.click(toggle);

    expect(screen.queryByText("Salvo.")).toBeNull();
    await second.answer({ sent: 0, tips: true });
    expect(screen.getByText("Salvo.")).toBeTruthy();
  });

  it("tira o erro da vez anterior enquanto o servidor não responde", async () => {
    const second = pendingSave();
    const setTips = vi
      .fn<EmailPreferenceCalls["setTips"]>()
      .mockRejectedValueOnce(new Error("recusado"))
      .mockReturnValueOnce(second.promise);
    render(<EmailPreferenceCard calls={callsWith({ setTips })} online />);
    const toggle = await screen.findByRole("switch", SWITCH);
    await user.click(toggle);
    await screen.findByText(SAVE_FAILED);

    await user.click(toggle);

    expect(screen.queryByText(SAVE_FAILED)).toBeNull();
    await second.answer({ sent: 0, tips: false });
  });
});

describe("o foco depois de uma leitura refeita", () => {
  it("vai ao interruptor uma vez só: a resposta de um salvar posterior não puxa o foco de volta", async () => {
    const save = pendingSave();
    const read = vi
      .fn<EmailPreferenceCalls["read"]>()
      .mockRejectedValueOnce(new Error("falhou"))
      .mockResolvedValue({ sent: 0, tips: true });
    render(
      <>
        <button type="button">Outro lugar</button>
        <EmailPreferenceCard
          calls={callsWith({ read, setTips: () => save.promise })}
          online
        />
      </>
    );
    await screen.findByRole("alert");
    await user.click(screen.getByRole("button", { name: "Tentar novamente" }));
    const toggle = await screen.findByRole("switch", SWITCH);
    expect(document.activeElement).toBe(toggle);
    await user.click(toggle);
    const elsewhere = screen.getByRole("button", { name: "Outro lugar" });
    act(() => elsewhere.focus());

    await save.answer({ sent: 0, tips: false });

    expect(toggle.getAttribute("aria-checked")).toBe("false");
    expect(document.activeElement).toBe(elsewhere);
  });
});

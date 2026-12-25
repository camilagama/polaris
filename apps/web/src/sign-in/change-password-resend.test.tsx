// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthAnswer } from "./password-model";
import {
  CHANGE_BUTTON,
  CHANGE_BUTTON_PENDING,
  CHANGE_DONE,
  CHANGE_RECENT_BUTTON,
  CHANGE_UNCONFIRMED,
  PASSWORD_REQUIRED,
} from "./password-texts";

const mocks = vi.hoisted(() => ({ postAuth: vi.fn(), signOut: vi.fn() }));

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

vi.mock("./password-model", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./password-model")>()),
  postAuth: mocks.postAuth,
}));

// the sign-out stays under way, as a slow one does
vi.mock("../offline/runtime/logout-control", () => ({
  useLogout: () => {
    const [busy, setBusy] = useState(false);
    return {
      blocked: null,
      busy,
      cancel: vi.fn(),
      discard: vi.fn(),
      message: null,
      showAttention: vi.fn(),
      start: () => {
        mocks.signOut();
        setBusy(true);
      },
    };
  },
}));

vi.mock("../offline/logout-dialog", () => ({
  LogoutDialog: () => null,
}));

const { ChangePasswordForm } = await import("./change-password-page");

const answer = (status: number, code: string | null = null): AuthAnswer => ({
  body: null,
  code,
  status,
});

const field = (name: string) =>
  document.querySelector(`input[name="${name}"]`) as HTMLInputElement;

function fill() {
  fireEvent.change(field("current-password"), {
    target: { value: "Atual123!" },
  });
  fireEvent.change(field("new-password"), { target: { value: "Nova12345!" } });
}

const submit = () =>
  act(async () => {
    fireEvent.submit(
      field("current-password").closest("form") as HTMLFormElement
    );
    await Promise.resolve();
  });

beforeEach(() => {
  mocks.postAuth.mockReset();
  mocks.signOut.mockReset();
});

afterEach(() => {
  cleanup();
});

describe("Trocar senha: o envio seguinte e a saída em andamento", () => {
  it("o aviso de senha trocada sai no envio seguinte, mesmo barrado na tela", async () => {
    mocks.postAuth.mockResolvedValue(answer(200));
    render(<ChangePasswordForm />);
    fill();
    await submit();
    expect(screen.getByText(CHANGE_DONE)).toBeTruthy();

    await submit();

    expect(screen.getByText(PASSWORD_REQUIRED)).toBeTruthy();
    expect(screen.queryByText(CHANGE_DONE)).toBeNull();
  });

  it("com o novo envio em andamento, o aviso da dúvida anterior sai da tela", async () => {
    mocks.postAuth.mockResolvedValueOnce(answer(500));
    render(<ChangePasswordForm />);
    fill();
    await submit();
    expect(screen.getByText(CHANGE_UNCONFIRMED)).toBeTruthy();

    mocks.postAuth.mockReturnValueOnce(new Promise(() => undefined));
    await submit();

    expect(
      screen.getByRole("button", { name: CHANGE_BUTTON_PENDING })
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: CHANGE_BUTTON })).toBeNull();
    expect(screen.queryByText(CHANGE_UNCONFIRMED)).toBeNull();
  });

  it("Entrar de novo fica desligado enquanto sai, e um segundo toque não sai outra vez", async () => {
    mocks.postAuth.mockResolvedValue(answer(403, "fresh_session_required"));
    render(<ChangePasswordForm />);
    fill();
    await submit();
    const again = screen.getByRole("button", {
      name: CHANGE_RECENT_BUTTON,
    }) as HTMLButtonElement;

    fireEvent.click(again);
    fireEvent.click(again);

    expect(again.disabled).toBe(true);
    expect(mocks.signOut).toHaveBeenCalledTimes(1);
  });
});

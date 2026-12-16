// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConfirmEmailPanel } from "./confirm-email-page";
import { ForgotPasswordPage } from "./forgot-password-page";
import { commonFailure } from "./password-model";
import {
  EMAIL_INVALID,
  EMAIL_LABEL,
  FORGOT_BUTTON,
  failureText,
  RESEND_BUTTON,
} from "./password-texts";

const mocks = vi.hoisted(() => ({
  challengeToken: vi.fn(),
  postAuth: vi.fn(),
}));

vi.mock("./turnstile", () => ({
  challengeToken: mocks.challengeToken,
  useChallenge: () => ({
    containerRef: { current: null },
    getToken: vi.fn(),
    retry: vi.fn(),
    state: "idle",
  }),
}));

vi.mock("./entry-methods", () => ({
  useEntryMethods: () => ({
    methods: { google: true, siteKey: "k", state: "ready" },
    retry: vi.fn(),
  }),
}));

vi.mock("./password-model", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./password-model")>()),
  postAuth: mocks.postAuth,
}));

const SCREENS = [
  {
    button: FORGOT_BUTTON,
    name: "Esqueci a senha",
    open: () => render(<ForgotPasswordPage />),
  },
  {
    button: RESEND_BUTTON,
    name: "Confirme seu e-mail",
    open: () =>
      render(<ConfirmEmailPanel email={null} intro="Confirme." siteKey="k" />),
  },
];

function emailField(): HTMLInputElement {
  return screen.getByLabelText(EMAIL_LABEL) as HTMLInputElement;
}

function errorId(field: HTMLElement): string {
  return `${field.id}-error`;
}

beforeEach(() => {
  mocks.challengeToken.mockReset().mockResolvedValue({ token: "tok" });
  mocks.postAuth
    .mockReset()
    .mockResolvedValue({ body: null, code: null, status: 200 });
});

afterEach(() => {
  cleanup();
});

describe.each(SCREENS)(
  "$name: o erro do e-mail e o endereço completo",
  ({ button, open }) => {
    async function submitWith(text: string) {
      const user = userEvent.setup();
      await user.type(emailField(), text);
      await user.click(screen.getByRole("button", { name: button }));
      return user;
    }

    it("o envio com e-mail inválido mostra o erro, marca o campo e foca nele", async () => {
      open();
      await submitWith("ana@loja");
      const field = emailField();
      expect(screen.getByText(EMAIL_INVALID)).toBeTruthy();
      expect(field.getAttribute("aria-invalid")).toBe("true");
      expect(field.getAttribute("aria-describedby")).toContain(errorId(field));
      expect(document.activeElement).toBe(field);
      expect(mocks.postAuth).not.toHaveBeenCalled();
    });

    it("completar o endereço tira o texto, o aria-invalid e a referência no aria-describedby", async () => {
      open();
      const user = await submitWith("ana@loja");
      await user.type(emailField(), ".com");
      const field = emailField();
      expect(screen.queryByText(EMAIL_INVALID)).toBeNull();
      expect(field.getAttribute("aria-invalid")).toBeNull();
      expect(field.getAttribute("aria-describedby") ?? "").not.toContain(
        errorId(field)
      );
    });

    it("enquanto o endereço segue incompleto o erro fica", async () => {
      open();
      const user = await submitWith("ana");
      await user.type(emailField(), "@loja");
      const field = emailField();
      expect(screen.getByText(EMAIL_INVALID)).toBeTruthy();
      expect(field.getAttribute("aria-invalid")).toBe("true");
      expect(field.getAttribute("aria-describedby")).toContain(errorId(field));
    });

    it("estragar o endereço de novo não mostra o erro antes do próximo envio", async () => {
      open();
      const user = await submitWith("ana@loja");
      await user.type(emailField(), ".com");
      await user.type(
        emailField(),
        "{Backspace}{Backspace}{Backspace}{Backspace}"
      );
      expect(emailField().value).toBe("ana@loja");
      expect(screen.queryByText(EMAIL_INVALID)).toBeNull();
      expect(emailField().getAttribute("aria-invalid")).toBeNull();
      await user.click(screen.getByRole("button", { name: button }));
      expect(screen.getByText(EMAIL_INVALID)).toBeTruthy();
    });

    it("o aviso de falha do servidor continua na tela enquanto a pessoa digita", async () => {
      mocks.postAuth.mockResolvedValue({ body: null, code: null, status: 429 });
      open();
      const user = await submitWith("ana@loja.com");
      const failure = failureText(
        commonFailure({ body: null, code: null, status: 429 }),
        "email"
      );
      expect(await screen.findByText(failure)).toBeTruthy();
      await user.type(emailField(), "x");
      await user.type(emailField(), "{Backspace}{Backspace}");
      expect(screen.getByText(failure)).toBeTruthy();
    });
  }
);

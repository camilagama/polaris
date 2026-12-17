// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConfirmEmailPanel } from "./confirm-email-page";
import { EmailSignInForm } from "./email-sign-in-form";
import { isCompleteEmail } from "./entry-progressive";
import { ForgotPasswordPage } from "./forgot-password-page";
import { emailProblem } from "./password-model";
import {
  EMAIL_INVALID,
  EMAIL_LABEL,
  FORGOT_BUTTON,
  RESEND_BUTTON,
} from "./password-texts";
import { SignUpPage } from "./sign-up-page";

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

vi.mock("./google-start", () => ({
  useGoogleStart: () => ({
    failure: null,
    start: vi.fn(),
    startedRef: { current: false },
    starting: false,
  }),
}));

vi.mock("./password-model", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./password-model")>()),
  postAuth: mocks.postAuth,
}));

const SAMPLES = [
  "",
  "   ",
  "ana",
  "ana@",
  "ana@loja",
  "ana@loja.",
  "ana@loja.c",
  "ana@loja.c1",
  "ana@loja.123",
  "maria@gmail,com.br",
  "maria@gmail.com,br",
  "maria..silva@x.com",
  "maria.@x.com",
  "maria@gmail.com.",
  "joão@gmail.com",
  "ana loja@x.com",
  "ana@@loja.com",
  "ana@loja.com",
  " ana@loja.com ",
  "Ana@Exemplo.COM",
  "a.b+c@x.com.br",
  "ana@loja.com.br",
];

describe("o endereço completo é o que o envio aceita", () => {
  it("ana@loja.c1 e maria@gmail,com.br não são completos; ana@loja.com, com ou sem espaços, é", () => {
    expect(isCompleteEmail("ana@loja.c1")).toBe(false);
    expect(isCompleteEmail("maria@gmail,com.br")).toBe(false);
    expect(isCompleteEmail("ana@loja.com")).toBe(true);
    expect(isCompleteEmail(" ana@loja.com ")).toBe(true);
  });

  it.each(SAMPLES)(
    "%j: completo quando emailProblem não aponta nada",
    (text) => {
      expect(isCompleteEmail(text)).toBe(emailProblem(text) === null);
    }
  );
});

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

beforeEach(() => {
  mocks.challengeToken.mockReset().mockResolvedValue({ token: "tok" });
  mocks.postAuth
    .mockReset()
    .mockResolvedValue({ body: null, code: null, status: 200 });
});

afterEach(() => {
  cleanup();
});

describe.each(SCREENS)("$name: o erro do e-mail", ({ button, open }) => {
  it("com o erro à vista, ana@loja.c1 o mantém e ana@loja.com o tira", async () => {
    open();
    const user = userEvent.setup();
    const field = screen.getByLabelText(EMAIL_LABEL) as HTMLInputElement;
    await user.type(field, "ana@loja");
    await user.click(screen.getByRole("button", { name: button }));
    expect(screen.getByText(EMAIL_INVALID)).toBeTruthy();
    await user.type(field, ".c1");
    expect(field.value).toBe("ana@loja.c1");
    expect(screen.getByText(EMAIL_INVALID)).toBeTruthy();
    expect(field.getAttribute("aria-invalid")).toBe("true");
    await user.type(field, "{Backspace}{Backspace}com");
    expect(field.value).toBe("ana@loja.com");
    expect(screen.queryByText(EMAIL_INVALID)).toBeNull();
    expect(field.getAttribute("aria-invalid")).toBeNull();
  });
});

const ENTRY_SCREENS = [
  {
    name: "Entrar",
    open: () =>
      render(
        <EmailSignInForm
          disabled={false}
          onSignedIn={vi.fn()}
          onUnverified={vi.fn()}
          siteKey={null}
        />
      ),
  },
  { name: "Criar conta", open: () => render(<SignUpPage />) },
];

describe.each(ENTRY_SCREENS)("$name: o erro do e-mail", ({ open }) => {
  it("com o erro à vista, ana@loja.c1 o mantém e ana@loja.com o tira", async () => {
    open();
    const user = userEvent.setup();
    const field = screen.getByLabelText(EMAIL_LABEL) as HTMLInputElement;
    await user.type(field, "ana@loja{Enter}");
    expect(screen.getByText(EMAIL_INVALID)).toBeTruthy();
    await user.type(field, ".c1");
    expect(field.value).toBe("ana@loja.c1");
    expect(screen.getByText(EMAIL_INVALID)).toBeTruthy();
    expect(field.getAttribute("aria-invalid")).toBe("true");
    await user.type(field, "{Backspace}{Backspace}com");
    expect(field.value).toBe("ana@loja.com");
    expect(screen.queryByText(EMAIL_INVALID)).toBeNull();
    expect(field.getAttribute("aria-invalid")).toBeNull();
  });
});

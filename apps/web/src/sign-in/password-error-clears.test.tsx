// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EmailSignInForm } from "./email-sign-in-form";
import {
  ACCEPT_REQUIRED,
  EMAIL_INVALID,
  EMAIL_LABEL,
  INCORRECT_CREDENTIALS,
  NEW_PASSWORD_LABEL,
  newPasswordText,
  PASSWORD_LABEL,
  PASSWORD_REQUIRED,
  SIGN_IN_BUTTON,
  SIGN_UP_BUTTON,
  SIGN_UP_TITLE,
} from "./password-texts";
import { ResetPasswordForm } from "./reset-password-page";
import { SignUpPage } from "./sign-up-page";

const mocks = vi.hoisted(() => ({
  challenge: {
    containerRef: { current: null },
    getToken: vi.fn(),
    retry: vi.fn(),
    state: "idle",
  },
  challengeToken: vi.fn(),
  postAuth: vi.fn(),
}));

vi.mock("./turnstile", () => ({
  challengeToken: mocks.challengeToken,
  useChallenge: () => mocks.challenge,
}));
vi.mock("./password-model", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./password-model")>()),
  postAuth: mocks.postAuth,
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

const EMAIL = "ana@loja.com";
const STRONG = "Segredo123!";

const refused = (code: string) => ({ body: null, code, status: 400 });

beforeEach(() => {
  mocks.challengeToken.mockResolvedValue({ token: "tok" });
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

const type = (input: HTMLElement, value: string) =>
  fireEvent.change(input, { target: { value } });

const submit = (form: HTMLElement) =>
  act(async () => {
    fireEvent.submit(form);
    await Promise.resolve();
  });

const describedBy = (input: HTMLElement) =>
  (input.getAttribute("aria-describedby") ?? "").split(" ").filter(Boolean);

const errorIdOf = (input: HTMLElement) =>
  describedBy(input).find((id) => id.endsWith("-error"));

describe("Entrar: o erro da senha sai quando a senha é digitada", () => {
  const mount = () =>
    render(
      <EmailSignInForm
        disabled={false}
        onSignedIn={vi.fn()}
        onUnverified={vi.fn()}
        siteKey={null}
      />
    );
  const emailField = () => screen.getByLabelText<HTMLInputElement>(EMAIL_LABEL);
  const passwordField = () =>
    screen.getByLabelText<HTMLInputElement>(PASSWORD_LABEL);
  const form = () => screen.getByRole("form", { name: SIGN_IN_BUTTON });

  it("a senha vazia mostra o erro e foca; a primeira letra tira o texto, o aria-invalid e a referência", async () => {
    mount();
    type(emailField(), EMAIL);
    await submit(form());

    expect(screen.getByText(PASSWORD_REQUIRED)).toBeTruthy();
    expect(document.activeElement).toBe(passwordField());
    expect(passwordField().getAttribute("aria-invalid")).toBe("true");
    const errorId = errorIdOf(passwordField());
    expect(errorId).toBeTruthy();

    type(passwordField(), "s");

    expect(screen.queryByText(PASSWORD_REQUIRED)).toBeNull();
    expect(passwordField().getAttribute("aria-invalid")).toBeNull();
    expect(describedBy(passwordField())).not.toContain(errorId);
  });

  it("digitar a senha não mexe no erro do e-mail", async () => {
    mount();
    type(emailField(), "ana@loja");
    await submit(form());
    expect(screen.getByText(EMAIL_INVALID)).toBeTruthy();
    expect(screen.getByText(PASSWORD_REQUIRED)).toBeTruthy();

    type(passwordField(), "s");

    expect(screen.queryByText(PASSWORD_REQUIRED)).toBeNull();
    expect(screen.getByText(EMAIL_INVALID)).toBeTruthy();
    expect(emailField().getAttribute("aria-invalid")).toBe("true");
  });

  it("depois de credenciais incorretas, o aviso do topo continua enquanto a senha é digitada", async () => {
    mocks.postAuth.mockResolvedValue({ body: null, code: null, status: 401 });
    mount();
    type(emailField(), EMAIL);
    type(passwordField(), "errada123");
    await submit(form());
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain(INCORRECT_CREDENTIALS);
    const alertId = alert.id;
    expect(describedBy(passwordField())).toContain(alertId);

    type(passwordField(), "n");

    expect(screen.getByRole("alert").textContent).toContain(
      INCORRECT_CREDENTIALS
    );
    expect(describedBy(passwordField())).toContain(alertId);
  });
});

describe("Criar conta: o erro da senha sai quando a senha é digitada", () => {
  const emailField = () => screen.getByLabelText<HTMLInputElement>("E-mail");
  const passwordField = () =>
    screen.getByLabelText<HTMLInputElement>(PASSWORD_LABEL);
  const form = () => screen.getByRole("form", { name: SIGN_UP_TITLE });
  const acceptBox = () => screen.getByRole("checkbox");

  it("com a senha recusada pelo servidor, a primeira mudança tira a frase e o aria-invalid", async () => {
    mocks.postAuth.mockResolvedValue(refused("password_missing_number"));
    render(<SignUpPage />);
    type(emailField(), EMAIL);
    type(passwordField(), STRONG);
    fireEvent.click(acceptBox());
    await submit(form());

    const phrase = newPasswordText("missing_number");
    expect(await screen.findByText(phrase)).toBeTruthy();
    expect(passwordField().getAttribute("aria-invalid")).toBe("true");
    const errorId = errorIdOf(passwordField());
    expect(errorId).toBeTruthy();

    type(passwordField(), `${STRONG}1`);

    expect(screen.queryByText(phrase)).toBeNull();
    expect(passwordField().getAttribute("aria-invalid")).toBeNull();
    expect(describedBy(passwordField())).not.toContain(errorId);
  });

  it("digitar a senha não mexe no erro do e-mail nem no do aceite", async () => {
    render(<SignUpPage />);
    type(emailField(), "ana@");
    type(passwordField(), "abc");
    await submit(form());
    expect(screen.getByText(EMAIL_INVALID)).toBeTruthy();
    expect(screen.getByText(ACCEPT_REQUIRED)).toBeTruthy();

    type(passwordField(), "abcd");

    expect(screen.getByText(EMAIL_INVALID)).toBeTruthy();
    expect(screen.getByText(ACCEPT_REQUIRED)).toBeTruthy();
    expect(screen.getByRole("button", { name: SIGN_UP_BUTTON })).toBeTruthy();
  });

  it("os requisitos que faltam seguem marcados até serem cumpridos", async () => {
    render(<SignUpPage />);
    type(emailField(), EMAIL);
    type(passwordField(), "abc");
    await submit(form());
    expect(passwordField().getAttribute("aria-invalid")).toBe("true");

    type(passwordField(), "abcd");
    expect(passwordField().getAttribute("aria-invalid")).toBe("true");

    type(passwordField(), STRONG);
    expect(passwordField().getAttribute("aria-invalid")).toBeNull();
  });
});

describe("Redefinir senha: o erro da senha sai quando a senha é digitada", () => {
  const passwordField = () =>
    screen.getByLabelText<HTMLInputElement>(NEW_PASSWORD_LABEL);
  const form = () => {
    const found = passwordField().closest("form");
    if (!found) {
      throw new Error("sem formulário");
    }
    return found;
  };

  it("com a senha recusada pelo servidor, a primeira mudança tira a frase e o aria-invalid", async () => {
    mocks.postAuth.mockResolvedValue(refused("password_missing_number"));
    render(<ResetPasswordForm siteKey="k" token="tok-link" />);
    type(passwordField(), STRONG);
    await submit(form());

    const phrase = newPasswordText("missing_number");
    expect(await screen.findByText(phrase)).toBeTruthy();
    expect(passwordField().getAttribute("aria-invalid")).toBe("true");
    const errorId = errorIdOf(passwordField());
    expect(errorId).toBeTruthy();

    type(passwordField(), `${STRONG}1`);

    expect(screen.queryByText(phrase)).toBeNull();
    expect(passwordField().getAttribute("aria-invalid")).toBeNull();
    expect(describedBy(passwordField())).not.toContain(errorId);
  });

  it("os requisitos que faltam seguem marcados até serem cumpridos", async () => {
    render(<ResetPasswordForm siteKey="k" token="tok-link" />);
    type(passwordField(), "abc");
    await submit(form());
    expect(passwordField().getAttribute("aria-invalid")).toBe("true");

    type(passwordField(), "abcd");
    expect(passwordField().getAttribute("aria-invalid")).toBe("true");

    type(passwordField(), STRONG);
    expect(passwordField().getAttribute("aria-invalid")).toBeNull();
  });
});

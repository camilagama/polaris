// @vitest-environment happy-dom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as PasswordModel from "./password-model";
import {
  ACCEPT_REQUIRED,
  CHALLENGE_BLOCKED,
  CONFIRM_TITLE,
  EMAIL_INVALID,
  EMAIL_REQUIRED,
  failureText,
  newPasswordText,
  PASSWORD_LABEL,
  PASSWORD_REQUIREMENTS_LABEL,
  SHOW_PASSWORD_LABEL,
  SIGN_UP_BUTTON,
  SIGN_UP_BUTTON_PENDING,
  SIGN_UP_TITLE,
} from "./password-texts";
import { GOOGLE_BUTTON_PENDING } from "./sign-in-texts";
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
  useChallenge: vi.fn(),
  useGoogleStart: vi.fn(),
}));

vi.mock("./turnstile", () => ({
  challengeToken: mocks.challengeToken,
  useChallenge: mocks.useChallenge,
}));
vi.mock("./password-model", async (importOriginal) => ({
  ...(await importOriginal<typeof PasswordModel>()),
  postAuth: mocks.postAuth,
}));
vi.mock("./entry-methods", () => ({
  useEntryMethods: () => ({
    methods: { google: true, siteKey: "k", state: "ready" },
    retry: vi.fn(),
  }),
}));
vi.mock("./google-start", () => ({ useGoogleStart: mocks.useGoogleStart }));

const EMAIL = "ana@loja.com";
const PASSWORD = "Segredo123!";
const HELP_LINE = /Precisa de ajuda\?/;

function googleStart(starting: boolean) {
  mocks.useGoogleStart.mockReturnValue({
    failure: null,
    start: vi.fn(),
    startedRef: { current: starting },
    starting,
  });
}

beforeEach(() => {
  mocks.challenge.state = "idle";
  mocks.useChallenge.mockReturnValue(mocks.challenge);
  googleStart(false);
  mocks.challengeToken.mockResolvedValue({ token: "tok" });
  mocks.postAuth.mockResolvedValue({ body: null, code: null, status: 200 });
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

const emailField = () => screen.getByLabelText<HTMLInputElement>("E-mail");
const passwordField = () =>
  screen.getByLabelText<HTMLInputElement>(PASSWORD_LABEL);
const acceptBox = () => screen.getByRole("checkbox");
const submitButton = () =>
  screen.getByRole<HTMLButtonElement>("button", { name: SIGN_UP_BUTTON });
const describedBy = (element: HTMLElement) =>
  element.getAttribute("aria-describedby")?.split(" ") ?? [];

async function fillForm(
  user: ReturnType<typeof userEvent.setup>,
  { accept = true, password = PASSWORD } = {}
) {
  await user.type(emailField(), EMAIL);
  await user.type(passwordField(), password);
  if (accept) {
    await user.click(acceptBox());
  }
}

describe("Criar conta: o desafio", () => {
  it("é pedido com a ação signup, a que o servidor confere no cadastro", () => {
    render(<SignUpPage />);
    expect(mocks.useChallenge).toHaveBeenCalledWith("k", "signup");
  });

  it("com o script ainda carregando o botão de criar fica desligado", () => {
    mocks.challenge.state = "loading";
    render(<SignUpPage />);
    expect(submitButton().disabled).toBe(true);
  });

  it("com o script bloqueado o botão de criar aponta para o aviso que diz o motivo", () => {
    mocks.challenge.state = "blocked";
    render(<SignUpPage />);
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain(CHALLENGE_BLOCKED);
    expect(describedBy(submitButton())).toContain(alert.id);
  });
});

describe("Criar conta: o e-mail e a senha", () => {
  it("apagar o e-mail esconde a senha, que não volta à mostra quando o e-mail é digitado de novo", async () => {
    const user = userEvent.setup();
    render(<SignUpPage />);
    await fillForm(user, { accept: false });
    await user.click(screen.getByRole("button", { name: SHOW_PASSWORD_LABEL }));
    expect(passwordField().type).toBe("text");
    await user.clear(emailField());
    expect(passwordField().type).toBe("password");
    await user.type(emailField(), EMAIL);
    expect(passwordField().type).toBe("password");
  });

  it("uma senha posta pelo gerenciador, ainda sem e-mail, abre a parte da senha", () => {
    render(<SignUpPage />);
    const region = () => document.querySelector('[data-slot="progressive"]');
    expect(region()?.hasAttribute("data-open")).toBe(false);
    fireEvent.change(passwordField(), { target: { value: PASSWORD } });
    expect(region()?.hasAttribute("data-open")).toBe(true);
  });

  it("Enter com o e-mail vazio pede o e-mail, sem dizer que está incompleto", async () => {
    const user = userEvent.setup();
    render(<SignUpPage />);
    await user.type(emailField(), "{Enter}");
    expect(screen.getByText(EMAIL_REQUIRED)).toBeTruthy();
    expect(screen.queryByText(EMAIL_INVALID)).toBeNull();
  });

  it("senha longa demais diz o limite ao enviar", async () => {
    const user = userEvent.setup();
    render(<SignUpPage />);
    await user.type(emailField(), EMAIL);
    fireEvent.change(passwordField(), {
      target: { value: `Aa1${"x".repeat(300)}` },
    });
    await user.click(acceptBox());
    await user.click(submitButton());
    expect(screen.getByText(newPasswordText("too_long"))).toBeTruthy();
    expect(mocks.postAuth).not.toHaveBeenCalled();
  });

  it("senha curta demais deixa o campo inválido, sem repetir a regra numa linha de erro", async () => {
    const user = userEvent.setup();
    render(<SignUpPage />);
    await fillForm(user, { password: "Ab1" });
    await user.click(submitButton());
    expect(passwordField().getAttribute("aria-invalid")).toBe("true");
    expect(screen.queryByText(newPasswordText("too_short"))).toBeNull();
  });

  it("enquanto falta uma regra o botão fica desligado e aponta para a lista de regras", async () => {
    const user = userEvent.setup();
    render(<SignUpPage />);
    await user.type(emailField(), EMAIL);
    await user.type(passwordField(), "abc");
    const rules = screen.getByRole("list", {
      name: PASSWORD_REQUIREMENTS_LABEL,
    });
    expect(submitButton().getAttribute("aria-disabled")).toBe("true");
    expect(describedBy(submitButton())).toContain(rules.id);
    await user.clear(passwordField());
    await user.type(passwordField(), PASSWORD);
    expect(submitButton().getAttribute("aria-disabled")).toBeNull();
    expect(describedBy(submitButton())).not.toContain(rules.id);
  });
});

describe("Criar conta: a caixa de aceite recusada", () => {
  it("fica inválida e descrita pela frase que diz o que falta", async () => {
    const user = userEvent.setup();
    render(<SignUpPage />);
    await fillForm(user, { accept: false });
    expect(acceptBox().getAttribute("aria-invalid")).toBeNull();
    await user.click(submitButton());
    expect(acceptBox().getAttribute("aria-invalid")).toBe("true");
    const [id] = describedBy(acceptBox());
    expect(document.getElementById(id ?? "")?.textContent).toBe(
      ACCEPT_REQUIRED
    );
  });
});

describe("Criar conta: o envio", () => {
  it("em andamento o botão diz que está criando e não aceita outro toque", async () => {
    mocks.postAuth.mockReturnValue(new Promise(() => undefined));
    const user = userEvent.setup();
    render(<SignUpPage />);
    await fillForm(user);
    await user.click(submitButton());
    const button = screen.getByRole<HTMLButtonElement>("button", {
      name: SIGN_UP_BUTTON_PENDING,
    });
    expect(button.disabled).toBe(true);
    expect(button.getAttribute("aria-busy")).toBe("true");
  });

  it("depois de o desafio falhar o botão volta a valer e envia de novo", async () => {
    mocks.challengeToken.mockResolvedValueOnce({ failure: "challenge" });
    const user = userEvent.setup();
    render(<SignUpPage />);
    await fillForm(user);
    await user.click(submitButton());
    await screen.findByText(failureText("challenge", "sign-up"));
    expect(submitButton().disabled).toBe(false);
    await user.click(submitButton());
    await waitFor(() => expect(mocks.postAuth).toHaveBeenCalledTimes(1));
  });

  it("depois de o servidor falhar o botão volta a valer e envia de novo", async () => {
    mocks.postAuth.mockResolvedValue({ body: null, code: null, status: 500 });
    const user = userEvent.setup();
    render(<SignUpPage />);
    await fillForm(user);
    await user.click(submitButton());
    await screen.findByText(failureText("unavailable", "sign-up"));
    expect(submitButton().disabled).toBe(false);
    await user.click(submitButton());
    await waitFor(() => expect(mocks.postAuth).toHaveBeenCalledTimes(2));
  });

  it("um novo envio tira o aviso da falha anterior", async () => {
    mocks.postAuth.mockResolvedValueOnce({
      body: null,
      code: null,
      status: 500,
    });
    mocks.postAuth.mockReturnValueOnce(new Promise(() => undefined));
    const user = userEvent.setup();
    render(<SignUpPage />);
    await fillForm(user);
    await user.click(submitButton());
    await screen.findByText(failureText("unavailable", "sign-up"));
    await user.click(submitButton());
    expect(
      screen.queryByText(failureText("unavailable", "sign-up"))
    ).toBeNull();
  });

  it("com a conta criada, o painel de confirmação mantém a linha de ajuda", async () => {
    const user = userEvent.setup();
    render(<SignUpPage />);
    await fillForm(user);
    await user.click(submitButton());
    await screen.findByRole("heading", { name: CONFIRM_TITLE });
    expect(screen.queryByRole("form", { name: SIGN_UP_TITLE })).toBeNull();
    expect(screen.getByText(HELP_LINE)).toBeTruthy();
  });
});

describe("Criar conta: o começo com o Google", () => {
  it("enquanto abre, o botão diz que está abrindo e fica desligado", () => {
    googleStart(true);
    render(<SignUpPage />);
    expect(
      screen.getByRole<HTMLButtonElement>("button", {
        name: GOOGLE_BUTTON_PENDING,
      }).disabled
    ).toBe(true);
  });
});

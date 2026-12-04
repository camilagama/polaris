// @vitest-environment happy-dom
import { LEGAL_PATHS } from "@polaris/domain/legal/legal-documents";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { documentTitle } from "../app-shell/navigation-model";
import type * as PasswordModel from "./password-model";
import { signUpLegalAcceptance } from "./password-model";
import {
  ACCEPT_REQUIRED,
  CONFIRM_TITLE,
  confirmSentText,
  EMAIL_INVALID,
  failureText,
  newPasswordText,
  PASSWORD_LABEL,
  SHOW_PASSWORD_LABEL,
  SIGN_UP_BUTTON,
  SIGN_UP_PAGE_TITLE,
  SIGN_UP_SUPPORT,
  SIGN_UP_TITLE,
} from "./password-texts";
import {
  GOOGLE_BUTTON,
  GOOGLE_NOT_OFFERED,
  PRIVACY_LINK,
  SIGN_IN_LIMIT,
  SIGN_IN_UNAVAILABLE,
  TERMS_LINK,
} from "./sign-in-texts";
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
  useEntryMethods: vi.fn(),
  useGoogleStart: vi.fn(),
}));

vi.mock("./turnstile", () => ({
  challengeToken: mocks.challengeToken,
  useChallenge: () => mocks.challenge,
}));
vi.mock("./password-model", async (importOriginal) => ({
  ...(await importOriginal<typeof PasswordModel>()),
  postAuth: mocks.postAuth,
}));
vi.mock("./entry-methods", () => ({
  useEntryMethods: mocks.useEntryMethods,
}));
vi.mock("./google-start", () => ({ useGoogleStart: mocks.useGoogleStart }));

const EMAIL = "ana@loja.com";
const PASSWORD = "Segredo123!";
const SIGN_UP_URL = "/api/auth/sign-up/email";

function offerMethods(google: boolean) {
  mocks.useEntryMethods.mockReturnValue({
    methods: { google, siteKey: "k", state: "ready" },
    retry: vi.fn(),
  });
}

function googleStart(failure: "indisponivel" | "limite" | null = null) {
  mocks.useGoogleStart.mockReturnValue({
    failure,
    start: vi.fn(),
    startedRef: { current: false },
    starting: false,
  });
}

beforeEach(() => {
  offerMethods(true);
  googleStart();
  mocks.challengeToken.mockResolvedValue({ token: "tok" });
  mocks.postAuth.mockResolvedValue({ body: null, code: null, status: 200 });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const emailField = () => screen.getByLabelText<HTMLInputElement>("E-mail");
const passwordField = () =>
  screen.getByLabelText<HTMLInputElement>(PASSWORD_LABEL);
const acceptBox = () => screen.getByRole("checkbox");
const form = () => screen.getByRole("form", { name: SIGN_UP_TITLE });
const submitButton = () => screen.getByRole("button", { name: SIGN_UP_BUTTON });
const googleButton = () =>
  screen.getByRole<HTMLButtonElement>("button", { name: GOOGLE_BUTTON });

async function typeEmail(
  user: ReturnType<typeof userEvent.setup>,
  value = EMAIL
) {
  await user.type(emailField(), value);
}

async function fillForm(
  user: ReturnType<typeof userEvent.setup>,
  { accept = true, email = EMAIL, password = PASSWORD } = {}
) {
  await typeEmail(user, email);
  await user.type(passwordField(), password);
  if (accept) {
    await user.click(acceptBox());
  }
}

describe("SignUpPage: a página abre", () => {
  it("diz sob o título o passo seguinte, que é o texto de apoio da moldura", () => {
    render(<SignUpPage />);
    expect(SIGN_UP_SUPPORT).toBe(
      "Crie a conta e, em seguida, dê um nome à sua loja."
    );
    const support = screen.getByText(SIGN_UP_SUPPORT);
    const title = screen.getByRole("heading", { name: SIGN_UP_TITLE });
    expect(title.nextElementSibling).toBe(support);
  });

  it("o título da aba, o Google ativo, a caixa de aceite desmarcada e os dois links em aba nova", () => {
    render(<SignUpPage />);
    expect(document.title).toBe(documentTitle(SIGN_UP_PAGE_TITLE));
    expect(googleButton().disabled).toBe(false);
    expect(screen.queryByText(GOOGLE_NOT_OFFERED)).toBeNull();
    expect(acceptBox().getAttribute("aria-checked")).toBe("false");
    for (const [text, path] of [
      [TERMS_LINK, LEGAL_PATHS.terms],
      [PRIVACY_LINK, LEGAL_PATHS.privacy],
    ] as const) {
      const link = within(form()).getByText(text).closest("a");
      expect(link?.getAttribute("href")).toBe(path);
      expect(link?.getAttribute("target")).toBe("_blank");
      expect(link?.getAttribute("rel")).toBe("noopener noreferrer");
    }
  });

  it("com o Google desligado no servidor, o botão fica desligado e a tela diz o motivo", () => {
    offerMethods(false);
    render(<SignUpPage />);
    expect(googleButton().disabled).toBe(true);
    expect(screen.getByText(GOOGLE_NOT_OFFERED)).toBeTruthy();
  });

  it("a senha e o aceite só abrem com o e-mail completo", async () => {
    const user = userEvent.setup();
    render(<SignUpPage />);
    const region = () => document.querySelector('[data-slot="progressive"]');
    expect(region()?.hasAttribute("data-open")).toBe(false);
    await typeEmail(user);
    expect(region()?.hasAttribute("data-open")).toBe(true);
  });

  it("o Google é de tinta até a senha abrir e de contorno depois, para o cartão ter um só botão de tinta", async () => {
    const user = userEvent.setup();
    render(<SignUpPage />);
    expect(googleButton().className).toContain("bg-primary");
    await typeEmail(user);
    expect(googleButton().className).toContain("bg-card");
    expect(googleButton().className).not.toContain("bg-primary");
    expect(submitButton().className).toContain("bg-primary");
  });
});

describe("SignUpPage: o botão nunca desliga por falta do aceite, o envio diz o que falta", () => {
  it("e-mail estragado depois de completo: mostra o erro do e-mail e o aceite junto, e foca o e-mail", async () => {
    const user = userEvent.setup();
    render(<SignUpPage />);
    await typeEmail(user);
    await user.type(
      emailField(),
      "{Backspace}{Backspace}{Backspace}{Backspace}"
    );
    await user.click(submitButton());
    expect(screen.getByText(EMAIL_INVALID)).toBeTruthy();
    expect(screen.getByText(ACCEPT_REQUIRED)).toBeTruthy();
    expect(document.activeElement).toBe(emailField());
    expect(mocks.challengeToken).not.toHaveBeenCalled();
    expect(mocks.postAuth).not.toHaveBeenCalled();
  });

  it("senha curta com o e-mail certo e a caixa desmarcada: foca a senha, marca a senha e mostra ACCEPT_REQUIRED junto", async () => {
    const user = userEvent.setup();
    render(<SignUpPage />);
    await typeEmail(user);
    await user.type(passwordField(), "abc");
    await user.click(submitButton());
    expect(document.activeElement).toBe(passwordField());
    expect(passwordField().getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByText(ACCEPT_REQUIRED)).toBeTruthy();
    expect(mocks.challengeToken).not.toHaveBeenCalled();
    expect(mocks.postAuth).not.toHaveBeenCalled();
  });

  it("e-mail e senha certos com a caixa desmarcada: mostra ACCEPT_REQUIRED, foca a caixa e marcar tira o erro", async () => {
    const user = userEvent.setup();
    render(<SignUpPage />);
    await fillForm(user, { accept: false });
    await user.click(submitButton());
    expect(screen.getByText(ACCEPT_REQUIRED)).toBeTruthy();
    expect(document.activeElement).toBe(acceptBox());
    expect(mocks.challengeToken).not.toHaveBeenCalled();
    expect(mocks.postAuth).not.toHaveBeenCalled();
    await user.click(acceptBox());
    expect(screen.queryByText(ACCEPT_REQUIRED)).toBeNull();
  });
});

describe("SignUpPage: criar a conta", () => {
  it("manda o e-mail sem espaços, o aceite legal e o token, e troca para o painel Confirme seu e-mail", async () => {
    const user = userEvent.setup();
    render(<SignUpPage />);
    await fillForm(user, { email: `  ${EMAIL} ` });
    await user.click(submitButton());
    expect(mocks.postAuth).toHaveBeenCalledTimes(1);
    expect(mocks.postAuth).toHaveBeenCalledWith(
      SIGN_UP_URL,
      {
        email: EMAIL,
        legalAcceptance: signUpLegalAcceptance(),
        name: "",
        password: PASSWORD,
      },
      { turnstileToken: "tok" }
    );
    expect(
      await screen.findByRole("heading", { name: CONFIRM_TITLE })
    ).toBeTruthy();
    expect(screen.getByText(confirmSentText(EMAIL))).toBeTruthy();
    expect(screen.queryByRole("form", { name: SIGN_UP_TITLE })).toBeNull();
    expect(screen.queryByLabelText(PASSWORD_LABEL)).toBeNull();
    expect(screen.queryByRole("checkbox")).toBeNull();
  });
});

describe("SignUpPage: o servidor responde", () => {
  it("o servidor também recusa o aceite: mostra ACCEPT_REQUIRED e foca a caixa", async () => {
    mocks.postAuth.mockResolvedValue({
      body: null,
      code: "legal_acceptance_required",
      status: 400,
    });
    const user = userEvent.setup();
    render(<SignUpPage />);
    await fillForm(user);
    await user.click(submitButton());
    expect(await screen.findByText(ACCEPT_REQUIRED)).toBeTruthy();
    expect(document.activeElement).toBe(acceptBox());
    expect(form()).toBeTruthy();
  });

  it("o servidor recusa a senha: mostra o texto do problema, foca a senha e mantém o formulário", async () => {
    mocks.postAuth.mockResolvedValue({
      body: null,
      code: "password_missing_number",
      status: 400,
    });
    const user = userEvent.setup();
    render(<SignUpPage />);
    await fillForm(user);
    await user.click(submitButton());
    expect(
      await screen.findByText(newPasswordText("missing_number"))
    ).toBeTruthy();
    expect(document.activeElement).toBe(passwordField());
    expect(form()).toBeTruthy();
    expect(screen.queryByRole("heading", { name: CONFIRM_TITLE })).toBeNull();
  });

  it("uma falha do servidor (500) mostra o texto da falha e mantém o formulário", async () => {
    mocks.postAuth.mockResolvedValue({ body: null, code: null, status: 500 });
    const user = userEvent.setup();
    render(<SignUpPage />);
    await fillForm(user);
    await user.click(submitButton());
    expect(
      await screen.findByText(failureText("unavailable", "sign-up"))
    ).toBeTruthy();
    expect(form()).toBeTruthy();
  });

  it("o desafio bloqueado mostra o texto do bloqueio e não chama o servidor", async () => {
    mocks.challengeToken.mockResolvedValue({ failure: "blocked" });
    const user = userEvent.setup();
    render(<SignUpPage />);
    await fillForm(user);
    await user.click(submitButton());
    expect(
      await screen.findByText(failureText("blocked", "sign-up"))
    ).toBeTruthy();
    expect(mocks.postAuth).not.toHaveBeenCalled();
  });
});

describe("SignUpPage: o envio duplo e a senha escondida", () => {
  it("com o envio em andamento, um segundo envio não chama o servidor de novo", async () => {
    mocks.postAuth.mockReturnValue(new Promise(() => undefined));
    const user = userEvent.setup();
    render(<SignUpPage />);
    await fillForm(user);
    await user.click(submitButton());
    expect(mocks.postAuth).toHaveBeenCalledTimes(1);
    fireEvent.submit(form());
    fireEvent.submit(form());
    expect(mocks.challengeToken).toHaveBeenCalledTimes(1);
    expect(mocks.postAuth).toHaveBeenCalledTimes(1);
  });

  it("um envio deixa a senha escondida de novo", async () => {
    mocks.postAuth.mockResolvedValue({ body: null, code: null, status: 500 });
    const user = userEvent.setup();
    render(<SignUpPage />);
    await fillForm(user);
    await user.click(screen.getByRole("button", { name: SHOW_PASSWORD_LABEL }));
    expect(passwordField().type).toBe("text");
    await user.click(submitButton());
    await screen.findByText(failureText("unavailable", "sign-up"));
    expect(passwordField().type).toBe("password");
  });
});

describe("SignUpPage: a falha de começar com o Google", () => {
  it.each([
    ["limite", SIGN_IN_LIMIT],
    ["indisponivel", SIGN_IN_UNAVAILABLE],
  ] as const)("%s mostra o texto da falha", (failure, text) => {
    googleStart(failure);
    render(<SignUpPage />);
    expect(screen.getByText(text)).toBeTruthy();
  });
});

// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { documentTitle } from "../app-shell/navigation-model";
import { carryForgotEmail, forgetForgotEmail } from "./forgot-email-memory";
import { ForgotPasswordPage } from "./forgot-password-page";
import type { AuthAnswer } from "./password-model";
import {
  CHALLENGE_BLOCKED,
  EMAIL_LABEL,
  FORGOT_BUTTON,
  FORGOT_SENT_TITLE,
  FORGOT_TITLE,
  failureText,
  forgotSentText,
  TOO_MANY_EMAILS,
  TRY_AGAIN,
  UNAVAILABLE,
} from "./password-texts";

const mocks = vi.hoisted(() => ({
  challengeToken: vi.fn(),
  postAuth: vi.fn(),
  useChallenge: vi.fn(),
  useEntryMethods: vi.fn(),
}));

vi.mock("./turnstile", () => ({
  challengeToken: mocks.challengeToken,
  useChallenge: mocks.useChallenge,
}));

vi.mock("./entry-methods", () => ({
  useEntryMethods: mocks.useEntryMethods,
}));

vi.mock("./password-model", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./password-model")>()),
  postAuth: mocks.postAuth,
}));

const EMAIL = "ana@loja.com";

const answer = (status: number): AuthAnswer => ({
  body: null,
  code: null,
  status,
});

function challengeIn(state: "blocked" | "idle" | "loading") {
  const challenge = {
    containerRef: { current: null },
    getToken: vi.fn(),
    retry: vi.fn(),
    state,
  };
  mocks.useChallenge.mockReturnValue(challenge);
}

const field = () => screen.getByLabelText<HTMLInputElement>(EMAIL_LABEL);
const button = () =>
  screen.getByRole<HTMLButtonElement>("button", { name: FORGOT_BUTTON });

async function send(email = EMAIL) {
  fireEvent.change(field(), { target: { value: email } });
  const form = field().closest("form");
  if (!form) {
    throw new Error("sem formulário");
  }
  await act(async () => {
    fireEvent.submit(form);
    await Promise.resolve();
  });
}

beforeEach(() => {
  mocks.challengeToken.mockReset().mockResolvedValue({ token: "tok" });
  mocks.postAuth.mockReset().mockResolvedValue(answer(200));
  mocks.useChallenge.mockReset();
  challengeIn("idle");
  mocks.useEntryMethods.mockReset().mockReturnValue({
    methods: { google: true, siteKey: "k", state: "ready" },
    retry: vi.fn(),
  });
  sessionStorage.clear();
  document.title = "Entrar · Polaris";
});

afterEach(() => {
  cleanup();
  forgetForgotEmail();
  document.title = "";
});

describe("o pedido recusado em Esqueci a senha", () => {
  it("um envio novo tira o aviso do anterior enquanto a resposta não chega", async () => {
    mocks.postAuth.mockResolvedValueOnce(answer(429));
    render(<ForgotPasswordPage />);
    await send();
    expect(screen.getByText(TOO_MANY_EMAILS)).toBeTruthy();

    let resolve: (value: AuthAnswer) => void = () => undefined;
    mocks.postAuth.mockReturnValueOnce(
      new Promise<AuthAnswer>((done) => {
        resolve = done;
      })
    );
    await send();

    expect(screen.queryByText(TOO_MANY_EMAILS)).toBeNull();
    await act(async () => {
      resolve(answer(200));
      await Promise.resolve();
    });
    expect(
      screen.getByRole("heading", { name: FORGOT_SENT_TITLE })
    ).toBeTruthy();
  });

  it("depois da recusa o botão volta a aceitar o envio", async () => {
    mocks.postAuth.mockResolvedValueOnce(answer(429));
    render(<ForgotPasswordPage />);
    await send();

    expect(screen.getByText(TOO_MANY_EMAILS)).toBeTruthy();
    expect(button().disabled).toBe(false);
    expect(button().getAttribute("aria-busy")).toBeNull();
  });

  it("a falha do servidor diz que não foi possível, não que houve pedidos demais", async () => {
    mocks.postAuth.mockResolvedValue(answer(500));
    render(<ForgotPasswordPage />);
    await send();

    expect(screen.getByRole("alert").textContent).toBe(UNAVAILABLE);
  });

  it("depois de a confirmação falhar o botão volta a aceitar o envio", async () => {
    mocks.challengeToken.mockResolvedValueOnce({ failure: "challenge" });
    render(<ForgotPasswordPage />);
    await send();

    expect(screen.getByText(failureText("challenge", "email"))).toBeTruthy();
    expect(button().disabled).toBe(false);
    expect(button().getAttribute("aria-busy")).toBeNull();
  });
});

describe("o endereço que Entrar entrega a Esqueci a senha", () => {
  // the carried value reaches the form as it is: the e-mail field only strips ASCII spaces
  it("vai ao servidor sem os espaços das pontas", async () => {
    carryForgotEmail(`\u00a0${EMAIL}\u00a0`);
    render(<ForgotPasswordPage />);
    const form = field().closest("form") as HTMLFormElement;
    await act(async () => {
      fireEvent.submit(form);
      await Promise.resolve();
    });

    expect(mocks.postAuth).toHaveBeenCalledWith(
      "/api/auth/request-password-reset",
      { email: EMAIL },
      { turnstileToken: "tok" }
    );
    expect(screen.getByRole("status").textContent).toBe(forgotSentText(EMAIL));
  });
});

describe("a confirmação em Esqueci a senha", () => {
  it("enquanto carrega, o botão não aceita o toque", () => {
    challengeIn("loading");
    render(<ForgotPasswordPage />);

    expect(button().disabled).toBe(true);
  });

  it("bloqueada, oferece 'Tentar novamente' e o botão diz o motivo", () => {
    challengeIn("blocked");
    render(<ForgotPasswordPage />);

    expect(screen.getByRole("button", { name: TRY_AGAIN })).toBeTruthy();
    const described = (button().getAttribute("aria-describedby") ?? "")
      .split(" ")
      .map((id) => document.getElementById(id)?.textContent);
    expect(described).toEqual([CHALLENGE_BLOCKED]);
  });
});

describe("a aba de Esqueci a senha antes do formulário", () => {
  it.each(["loading", "unavailable"])(
    "com a abertura em %s, a aba já diz o nome da página",
    (state) => {
      mocks.useEntryMethods.mockReturnValue({
        methods: { state },
        retry: vi.fn(),
      });
      render(<ForgotPasswordPage />);

      expect(screen.queryByLabelText(EMAIL_LABEL)).toBeNull();
      expect(document.title).toBe(documentTitle(FORGOT_TITLE));
    }
  );
});

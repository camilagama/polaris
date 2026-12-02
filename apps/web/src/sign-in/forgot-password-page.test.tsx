// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { documentTitle } from "../app-shell/navigation-model";
import { ForgotPasswordPage } from "./forgot-password-page";
import type { AuthAnswer } from "./password-model";
import {
  EMAIL_INVALID,
  EMAIL_LABEL,
  FORGOT_BUTTON,
  FORGOT_BUTTON_PENDING,
  FORGOT_SENT,
  FORGOT_TITLE,
  failureText,
  TOO_MANY_EMAILS,
} from "./password-texts";
import type { Challenge } from "./turnstile";

const mocks = vi.hoisted(() => ({
  challengeToken: vi.fn(),
  postAuth: vi.fn(),
  useChallenge: vi.fn(),
}));

vi.mock("./turnstile", () => ({
  challengeToken: mocks.challengeToken,
  useChallenge: mocks.useChallenge,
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

const REQUEST_PATH = "/api/auth/request-password-reset";

function answer(status: number, code: string | null = null): AuthAnswer {
  return { body: null, code, status };
}

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function fakeChallenge(): Challenge {
  return {
    containerRef: { current: null },
    getToken: vi.fn(),
    retry: vi.fn(),
    state: "idle",
  };
}

function emailField(): HTMLInputElement {
  return screen.getByLabelText(EMAIL_LABEL) as HTMLInputElement;
}

async function sendWith(email: string) {
  const user = userEvent.setup();
  const field = emailField();
  await user.clear(field);
  await user.type(field, email);
  await user.click(screen.getByRole("button", { name: FORGOT_BUTTON }));
}

beforeEach(() => {
  mocks.challengeToken.mockReset().mockResolvedValue({ token: "tok" });
  mocks.postAuth.mockReset().mockResolvedValue(answer(200));
  mocks.useChallenge.mockReset().mockReturnValue(fakeChallenge());
});

afterEach(() => {
  cleanup();
});

describe("a página do pedido de nova senha (esqueci a senha)", () => {
  it("abre com o título da página, o campo de e-mail e o desafio da ação do pedido", () => {
    render(<ForgotPasswordPage />);
    expect(document.title).toBe(documentTitle(FORGOT_TITLE));
    expect(screen.getByRole("heading", { name: FORGOT_TITLE })).toBeTruthy();
    expect(emailField()).toBeTruthy();
    expect(mocks.useChallenge).toHaveBeenCalledWith(
      "k",
      "password_reset_request"
    );
  });

  it("e-mail inválido mostra o erro e foca o campo, sem pedir o desafio nem chamar o servidor", async () => {
    render(<ForgotPasswordPage />);
    await sendWith("ana@loja");
    expect(screen.getByText(EMAIL_INVALID)).toBeTruthy();
    expect(document.activeElement).toBe(emailField());
    expect(mocks.challengeToken).not.toHaveBeenCalled();
    expect(mocks.postAuth).not.toHaveBeenCalled();
  });

  it.each([
    ["200 sem corpo", answer(200)],
    ["204 sem corpo", answer(204)],
    [
      "200 com corpo de e-mail sem conta",
      { body: { status: false }, code: "USER_NOT_FOUND", status: 200 },
    ],
  ])(
    "a resposta é a mesma com e sem conta: o 2xx (%s) mostra a mesma linha de envio",
    async (_name, reply) => {
      mocks.postAuth.mockResolvedValue(reply);
      render(<ForgotPasswordPage />);
      await sendWith("ana@loja.com");
      expect(mocks.challengeToken).toHaveBeenCalledTimes(1);
      expect(mocks.postAuth).toHaveBeenCalledTimes(1);
      expect(mocks.postAuth).toHaveBeenCalledWith(
        REQUEST_PATH,
        { email: "ana@loja.com" },
        { turnstileToken: "tok" }
      );
      expect(await screen.findByText(FORGOT_SENT)).toBeTruthy();
      expect(screen.queryByRole("alert")).toBeNull();
    }
  );

  it("uma recusa nova tira a linha verde do envio anterior: as duas nunca aparecem juntas", async () => {
    render(<ForgotPasswordPage />);
    await sendWith("ana@loja.com");
    expect(await screen.findByText(FORGOT_SENT)).toBeTruthy();

    mocks.postAuth.mockResolvedValue(answer(429));
    await sendWith("ana@loja.com");
    expect(await screen.findByText(TOO_MANY_EMAILS)).toBeTruthy();
    expect(screen.queryByText(FORGOT_SENT)).toBeNull();
  });

  it("a falha do desafio mostra a falha, não chama o servidor e tira a linha verde do envio anterior", async () => {
    render(<ForgotPasswordPage />);
    await sendWith("ana@loja.com");
    expect(await screen.findByText(FORGOT_SENT)).toBeTruthy();
    mocks.postAuth.mockClear();

    mocks.challengeToken.mockResolvedValue({ failure: "blocked" });
    await sendWith("ana@loja.com");
    expect(
      await screen.findByText(failureText("blocked", "email"))
    ).toBeTruthy();
    expect(screen.queryByText(FORGOT_SENT)).toBeNull();
    expect(mocks.postAuth).not.toHaveBeenCalled();
  });

  it("o botão desabilitado não deixa clicar e o envio direto do formulário, com o primeiro pendente, não faz nada", async () => {
    const pending = deferred<AuthAnswer>();
    mocks.postAuth.mockReturnValue(pending.promise);
    render(<ForgotPasswordPage />);
    await sendWith("ana@loja.com");
    expect(
      await screen.findByRole("button", { name: FORGOT_BUTTON_PENDING })
    ).toBeTruthy();
    expect(mocks.postAuth).toHaveBeenCalledTimes(1);

    const form = emailField().closest("form");
    expect(form).not.toBeNull();
    fireEvent.submit(form as HTMLFormElement);
    expect(mocks.challengeToken).toHaveBeenCalledTimes(1);
    expect(mocks.postAuth).toHaveBeenCalledTimes(1);
    expect(
      screen.getByRole("button", { name: FORGOT_BUTTON_PENDING })
    ).toBeTruthy();

    pending.resolve(answer(200));
    expect(await screen.findByText(FORGOT_SENT)).toBeTruthy();
  });
});

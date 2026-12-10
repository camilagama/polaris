// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { documentTitle } from "../app-shell/navigation-model";
import { ForgotPasswordPage } from "./forgot-password-page";
import type { AuthAnswer } from "./password-model";
import {
  BACK_TO_SIGN_IN,
  EMAIL_INVALID,
  EMAIL_LABEL,
  FORGOT_BUTTON,
  FORGOT_BUTTON_PENDING,
  FORGOT_SENT_TITLE,
  FORGOT_SUPPORT,
  FORGOT_TITLE,
  FORGOT_USE_OTHER_EMAIL,
  forgotSentText,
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

function statusTexts(): string {
  return screen
    .queryAllByRole("status")
    .map((node) => node.textContent)
    .join(" ");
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
    "a resposta é a mesma com e sem conta: o 2xx (%s) troca o formulário pelo aviso com o e-mail digitado",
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
      expect(
        await screen.findByText(
          (_text, node) =>
            node?.getAttribute("role") === "status" &&
            node.textContent === forgotSentText("ana@loja.com")
        )
      ).toBeTruthy();
      expect(screen.queryByRole("alert")).toBeNull();
    }
  );

  it("depois do envio o formulário e o apoio saem, o título e a aba mudam e o foco vai ao aviso", async () => {
    render(<ForgotPasswordPage />);
    await sendWith("  ana@loja.com ");
    const notice = await screen.findByText(
      (_text, node) =>
        node?.getAttribute("role") === "status" &&
        node.textContent === forgotSentText("ana@loja.com")
    );
    expect(document.activeElement).toBe(notice);
    expect(
      screen.getByRole("heading", { name: FORGOT_SENT_TITLE })
    ).toBeTruthy();
    expect(screen.queryByRole("heading", { name: FORGOT_TITLE })).toBeNull();
    expect(document.title).toBe(documentTitle(FORGOT_SENT_TITLE));
    expect(document.title).toBe("Veja seu e-mail · Polaris");
    expect(screen.queryByText(FORGOT_SUPPORT)).toBeNull();
    expect(screen.queryByLabelText(EMAIL_LABEL)).toBeNull();
    expect(screen.queryByRole("button", { name: FORGOT_BUTTON })).toBeNull();
    expect(
      screen.getByRole("button", { name: FORGOT_USE_OTHER_EMAIL })
    ).toBeTruthy();
    expect(
      screen.getByRole("link", { name: BACK_TO_SIGN_IN }).getAttribute("href")
    ).toBe("/entrar");
  });

  it("o e-mail do aviso fica numa peça só, sem quebra no meio", async () => {
    render(<ForgotPasswordPage />);
    await sendWith("ana@loja.com");
    await screen.findByText("ana@loja.com");
    expect(screen.getByText("ana@loja.com").className).toContain(
      "inline-block"
    );
  });

  it("'Usar outro e-mail' volta ao formulário com o e-mail preenchido, o foco no campo, o título e a aba de antes", async () => {
    render(<ForgotPasswordPage />);
    await sendWith("ana@loja.com");
    const user = userEvent.setup();
    await user.click(
      await screen.findByRole("button", { name: FORGOT_USE_OTHER_EMAIL })
    );
    expect(emailField().value).toBe("ana@loja.com");
    expect(document.activeElement).toBe(emailField());
    expect(screen.getByRole("heading", { name: FORGOT_TITLE })).toBeTruthy();
    expect(document.title).toBe(documentTitle(FORGOT_TITLE));
    expect(screen.getByText(FORGOT_SUPPORT)).toBeTruthy();
    expect(statusTexts()).not.toContain("enviamos");
  });

  it("pedir de novo depois de 'Usar outro e-mail' manda o endereço novo e mostra o aviso dele", async () => {
    render(<ForgotPasswordPage />);
    await sendWith("ana@loja.com");
    await userEvent
      .setup()
      .click(
        await screen.findByRole("button", { name: FORGOT_USE_OTHER_EMAIL })
      );
    await sendWith("bia@loja.com");
    expect(mocks.postAuth).toHaveBeenLastCalledWith(
      REQUEST_PATH,
      { email: "bia@loja.com" },
      { turnstileToken: "tok" }
    );
    expect(
      await screen.findByText(
        (_text, node) =>
          node?.getAttribute("role") === "status" &&
          node.textContent === forgotSentText("bia@loja.com")
      )
    ).toBeTruthy();
  });

  it("uma recusa depois de voltar ao formulário mostra só a recusa, sem o aviso do envio anterior", async () => {
    render(<ForgotPasswordPage />);
    await sendWith("ana@loja.com");
    await userEvent
      .setup()
      .click(
        await screen.findByRole("button", { name: FORGOT_USE_OTHER_EMAIL })
      );

    mocks.postAuth.mockResolvedValue(answer(429));
    await sendWith("ana@loja.com");
    expect(await screen.findByText(TOO_MANY_EMAILS)).toBeTruthy();
    expect(screen.queryByText(FORGOT_SENT_TITLE)).toBeNull();
    expect(statusTexts()).not.toContain("enviamos");
  });

  it("a recusa do limite no primeiro pedido fica no formulário, com o título de sempre", async () => {
    mocks.postAuth.mockResolvedValue(answer(429));
    render(<ForgotPasswordPage />);
    await sendWith("ana@loja.com");
    expect(await screen.findByText(TOO_MANY_EMAILS)).toBeTruthy();
    expect(screen.getByRole("heading", { name: FORGOT_TITLE })).toBeTruthy();
    expect(document.title).toBe(documentTitle(FORGOT_TITLE));
  });

  it("a falha do desafio mostra a falha e não chama o servidor", async () => {
    mocks.challengeToken.mockResolvedValue({ failure: "blocked" });
    render(<ForgotPasswordPage />);
    await sendWith("ana@loja.com");
    expect(
      await screen.findByText(failureText("blocked", "email"))
    ).toBeTruthy();
    expect(mocks.postAuth).not.toHaveBeenCalled();
  });

  it("o botão desabilitado não deixa clicar e o envio direto do formulário, com o primeiro pendente, não faz nada", async () => {
    const pending = deferred<AuthAnswer>();
    mocks.postAuth.mockReturnValue(pending.promise);
    render(<ForgotPasswordPage />);
    await sendWith("ana@loja.com");
    const button = await screen.findByRole("button", {
      name: FORGOT_BUTTON_PENDING,
    });
    expect(mocks.postAuth).toHaveBeenCalledTimes(1);
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(button.getAttribute("aria-busy")).toBe("true");

    fireEvent.click(button);
    expect(mocks.challengeToken).toHaveBeenCalledTimes(1);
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
    expect(
      await screen.findByRole("heading", { name: FORGOT_SENT_TITLE })
    ).toBeTruthy();
  });
});

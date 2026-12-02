// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { documentTitle } from "../app-shell/navigation-model";
import {
  ConfirmEmailPage,
  ConfirmEmailPanel,
  VerifyLink,
} from "./confirm-email-page";
import type { AuthAnswer } from "./password-model";
import {
  CONFIRM_CHECKING,
  CONFIRM_DONE,
  CONFIRM_EXPIRED,
  CONFIRM_INVALID,
  CONFIRM_NO_LINK,
  CONFIRM_PAGE_TITLE,
  EMAIL_LABEL,
  emailText,
  failureText,
  GO_TO_SIGN_IN,
  RESEND_BUTTON,
  RESENT,
  TRY_AGAIN,
} from "./password-texts";

const VERIFY_PATH = "/api/email-verification";
const RESEND_PATH = "/api/auth/send-verification-email";
const PASSWORD_TOKEN = "tok";

const { postAuth, challengeToken } = vi.hoisted(() => ({
  challengeToken: vi.fn(),
  postAuth: vi.fn(),
}));

vi.mock("./turnstile", () => ({
  challengeToken,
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
  postAuth,
}));

function answer(status: number, code: string | null = null): AuthAnswer {
  return { body: null, code, status };
}

function answerByPath(
  verification: AuthAnswer,
  resend: AuthAnswer = answer(200)
) {
  postAuth.mockImplementation(async (path: string) =>
    path === VERIFY_PATH ? verification : resend
  );
}

function openLink(hash: string) {
  window.history.replaceState({}, "", `/confirmar-email${hash}`);
}

function emailField() {
  return screen.getByLabelText(EMAIL_LABEL);
}

beforeEach(() => {
  postAuth.mockReset();
  challengeToken.mockReset();
  challengeToken.mockResolvedValue({ token: PASSWORD_TOKEN });
  openLink("");
});

afterEach(() => {
  cleanup();
});

describe("ConfirmEmailPage: o link do e-mail", () => {
  it("o token sai da barra de endereço e a verificação roda uma só vez, no corpo", async () => {
    answerByPath(answer(200));
    openLink("#token=tok-link");
    const page = render(<ConfirmEmailPage />);

    expect(window.location.hash).toBe("");
    expect(screen.getByText(CONFIRM_CHECKING)).toBeTruthy();
    expect(document.title).toBe(documentTitle(CONFIRM_PAGE_TITLE));
    await waitFor(() => expect(screen.getByText(CONFIRM_DONE)).toBeTruthy());

    page.rerender(<ConfirmEmailPage />);
    expect(postAuth).toHaveBeenCalledTimes(1);
    expect(postAuth).toHaveBeenCalledWith(VERIFY_PATH, { token: "tok-link" });
  });

  it("uma requisição por carga de página, mesmo com o efeito rodando duas vezes", async () => {
    answerByPath(answer(200));
    render(
      <StrictMode>
        <VerifyLink siteKey="k" token="tok-link" />
      </StrictMode>
    );
    await waitFor(() => expect(screen.getByText(CONFIRM_DONE)).toBeTruthy());
    expect(postAuth).toHaveBeenCalledTimes(1);
  });

  it("um link já usado responde 2xx e mostra confirmado: uma recarga nunca diz que o link venceu", async () => {
    answerByPath(answer(200));
    openLink("#token=tok-link");
    render(<ConfirmEmailPage />);

    await waitFor(() => expect(screen.getByText(CONFIRM_DONE)).toBeTruthy());
    const signIn = screen.getByRole("link", { name: GO_TO_SIGN_IN });
    expect(signIn.getAttribute("href")).toBe("/entrar");
    expect(screen.queryByText(CONFIRM_EXPIRED)).toBeNull();
    expect(screen.queryByText(CONFIRM_INVALID)).toBeNull();
  });

  it("o link vencido e o link inválido pedem outro, cada um com a sua frase", async () => {
    expect(CONFIRM_EXPIRED).not.toBe(CONFIRM_INVALID);

    answerByPath(answer(400, "verification_link_expired"));
    openLink("#token=tok-link");
    const expired = render(<ConfirmEmailPage />);
    await waitFor(() => expect(screen.getByText(CONFIRM_EXPIRED)).toBeTruthy());
    expect(screen.queryByText(CONFIRM_INVALID)).toBeNull();
    expect(emailField()).toBeTruthy();
    expect(screen.getByRole("button", { name: RESEND_BUTTON })).toBeTruthy();
    expired.unmount();

    answerByPath(answer(400));
    openLink("#token=tok-link");
    render(<ConfirmEmailPage />);
    await waitFor(() => expect(screen.getByText(CONFIRM_INVALID)).toBeTruthy());
    expect(screen.queryByText(CONFIRM_EXPIRED)).toBeNull();
    expect(emailField()).toBeTruthy();
    expect(screen.getByRole("button", { name: RESEND_BUTTON })).toBeTruthy();
  });

  it.each([
    ["o limite de tentativas", answer(429), "limit"],
    ["o servidor fora do ar", answer(503), "unavailable"],
    ["a rede fora do ar", answer(0), "unavailable"],
  ] as const)(
    "com %s, mostra a falha e Tentar novamente pergunta de novo",
    async (_name, refused, failure) => {
      answerByPath(refused);
      openLink("#token=tok-link");
      render(<ConfirmEmailPage />);

      const alert = await screen.findByRole("alert");
      expect(alert.textContent).toBe(failureText(failure, "other"));
      expect(postAuth).toHaveBeenCalledTimes(1);

      answerByPath(answer(200));
      const retry = screen.getByRole("button", { name: TRY_AGAIN });
      await userEvent.click(retry);

      expect(postAuth).toHaveBeenCalledTimes(2);
      expect(postAuth).toHaveBeenLastCalledWith(VERIFY_PATH, {
        token: "tok-link",
      });
      await waitFor(() => expect(screen.getByText(CONFIRM_DONE)).toBeTruthy());
    }
  );

  it("Tentar novamente volta a Confirmando o e-mail enquanto espera", async () => {
    answerByPath(answer(503));
    openLink("#token=tok-link");
    render(<ConfirmEmailPage />);
    await screen.findByRole("alert");

    postAuth.mockImplementation(() => new Promise(() => undefined));
    await userEvent.click(screen.getByRole("button", { name: TRY_AGAIN }));

    expect(screen.getByText(CONFIRM_CHECKING)).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("uma rejeição da requisição vira falha, não tela em branco", async () => {
    postAuth.mockRejectedValue(new Error("rede"));
    openLink("#token=tok-link");
    render(<ConfirmEmailPage />);

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe(failureText("unavailable", "other"));
  });

  it("sem o link na barra, oferece outro e-mail e não chama o servidor", async () => {
    render(<ConfirmEmailPage />);

    expect(await screen.findByText(CONFIRM_NO_LINK)).toBeTruthy();
    expect(emailField()).toBeTruthy();
    expect(postAuth).not.toHaveBeenCalled();
  });
});

describe("ConfirmEmailPanel: o reenvio", () => {
  it("com o endereço da memória não pede o e-mail e reenvia para ele", async () => {
    postAuth.mockResolvedValue(answer(200));
    render(
      <ConfirmEmailPanel email="ana@loja.com" intro="Confirme." siteKey="k" />
    );

    expect(screen.queryByLabelText(EMAIL_LABEL)).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: RESEND_BUTTON }));

    expect(challengeToken).toHaveBeenCalledTimes(1);
    expect(postAuth).toHaveBeenCalledWith(
      RESEND_PATH,
      { email: "ana@loja.com" },
      { turnstileToken: PASSWORD_TOKEN }
    );
    expect(await screen.findByText(RESENT)).toBeTruthy();
  });

  it.each([200, 204])(
    "o reenvio mostra a mesma linha com qualquer 2xx (%i)",
    async (status) => {
      postAuth.mockResolvedValue(answer(status));
      render(
        <ConfirmEmailPanel email="ana@loja.com" intro="Confirme." siteKey="k" />
      );

      await userEvent.click(
        screen.getByRole("button", { name: RESEND_BUTTON })
      );

      expect(await screen.findByText(RESENT)).toBeTruthy();
      expect(screen.queryByRole("alert")).toBeNull();
    }
  );

  it("sem o endereço da memória, um e-mail malformado mostra o erro, foca o campo e não chama o servidor", async () => {
    render(<ConfirmEmailPanel email={null} intro="Confirme." siteKey="k" />);

    await userEvent.type(emailField(), "ana@loja");
    await userEvent.click(screen.getByRole("button", { name: RESEND_BUTTON }));

    expect(screen.getByText(emailText("invalid") as string)).toBeTruthy();
    expect(document.activeElement).toBe(emailField());
    expect(challengeToken).not.toHaveBeenCalled();
    expect(postAuth).not.toHaveBeenCalled();
  });

  it("sem o endereço da memória, o campo vazio diz que o e-mail é obrigatório", async () => {
    render(<ConfirmEmailPanel email={null} intro="Confirme." siteKey="k" />);

    await userEvent.click(screen.getByRole("button", { name: RESEND_BUTTON }));

    expect(screen.getByText(emailText("required") as string)).toBeTruthy();
    expect(postAuth).not.toHaveBeenCalled();
  });

  it("o e-mail digitado vai sem os espaços das pontas", async () => {
    postAuth.mockResolvedValue(answer(200));
    render(<ConfirmEmailPanel email={null} intro="Confirme." siteKey="k" />);

    await userEvent.type(emailField(), " ana@loja.com ");
    await userEvent.click(screen.getByRole("button", { name: RESEND_BUTTON }));

    expect(postAuth).toHaveBeenCalledWith(
      RESEND_PATH,
      { email: "ana@loja.com" },
      { turnstileToken: PASSWORD_TOKEN }
    );
    expect(await screen.findByText(RESENT)).toBeTruthy();
  });

  it("uma tentativa nova apaga a linha e o aviso da anterior", async () => {
    postAuth.mockResolvedValueOnce(answer(200));
    render(
      <ConfirmEmailPanel email="ana@loja.com" intro="Confirme." siteKey="k" />
    );
    const resend = screen.getByRole("button", { name: RESEND_BUTTON });

    await userEvent.click(resend);
    expect(await screen.findByText(RESENT)).toBeTruthy();

    postAuth.mockResolvedValueOnce(answer(429));
    await userEvent.click(resend);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe(failureText("limit", "email"));
    expect(screen.queryByText(RESENT)).toBeNull();

    postAuth.mockResolvedValueOnce(answer(200));
    await userEvent.click(resend);
    expect(await screen.findByText(RESENT)).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("o desafio do navegador bloqueado mostra a falha e não chama o servidor", async () => {
    challengeToken.mockResolvedValue({ failure: "blocked" });
    render(
      <ConfirmEmailPanel email="ana@loja.com" intro="Confirme." siteKey="k" />
    );

    await userEvent.click(screen.getByRole("button", { name: RESEND_BUTTON }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe(failureText("blocked", "email"));
    expect(postAuth).not.toHaveBeenCalled();
  });

  it("uma recusa do desafio no servidor mostra a falha do desafio", async () => {
    postAuth.mockResolvedValue(answer(403, "auth_challenge_failed"));
    render(
      <ConfirmEmailPanel email="ana@loja.com" intro="Confirme." siteKey="k" />
    );

    await userEvent.click(screen.getByRole("button", { name: RESEND_BUTTON }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe(failureText("challenge", "email"));
    expect(screen.queryByText(RESENT)).toBeNull();
  });

  it("o envio duplo enquanto a primeira resposta não chegou não pede de novo", async () => {
    let finish: (value: AuthAnswer) => void = () => undefined;
    postAuth.mockImplementation(
      () =>
        new Promise<AuthAnswer>((resolve) => {
          finish = resolve;
        })
    );
    render(
      <ConfirmEmailPanel email="ana@loja.com" intro="Confirme." siteKey="k" />
    );
    const form = screen
      .getByRole("button", { name: RESEND_BUTTON })
      .closest("form") as HTMLFormElement;

    fireEvent.submit(form);
    await waitFor(() => expect(postAuth).toHaveBeenCalledTimes(1));
    fireEvent.submit(form);
    fireEvent.submit(form);

    expect(postAuth).toHaveBeenCalledTimes(1);
    expect(challengeToken).toHaveBeenCalledTimes(1);

    act(() => {
      finish(answer(200));
    });
    expect(await screen.findByText(RESENT)).toBeTruthy();
  });
});

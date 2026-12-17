// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type AuthAnswer, changeOutcome, resetOutcome } from "./password-model";
import {
  ASK_NEW_LINK,
  BACK_TO_SIGN_IN,
  CHANGE_DONE,
  CHANGE_UNCONFIRMED,
  CURRENT_PASSWORD_WRONG,
  failureText,
  NEW_PASSWORD_LABEL,
  RESET_DONE,
  RESET_LINK_GONE_AFTER_DOUBT,
  RESET_LINK_INVALID,
  RESET_UNCONFIRMED,
  TOO_MANY_TRIES,
  UNAVAILABLE,
} from "./password-texts";

const postAuth = vi.hoisted(() => vi.fn());
const challengeToken = vi.hoisted(() => vi.fn());

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

vi.mock("./password-model", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./password-model")>()),
  postAuth,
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

vi.mock("../offline/runtime/logout-control", () => ({
  useLogout: () => ({
    blocked: null,
    busy: false,
    cancel: vi.fn(),
    discard: vi.fn(),
    message: null,
    showAttention: vi.fn(),
    start: vi.fn(),
  }),
}));

vi.mock("../app-shell/session-ended-notice", () => ({
  SessionEndedNotice: () => <div data-testid="session-ended" />,
}));

vi.mock("../offline/logout-dialog", () => ({
  LogoutDialog: () => <div data-testid="logout-dialog" />,
}));

const { ChangePasswordForm } = await import("./change-password-page");
const { ResetPasswordForm } = await import("./reset-password-page");

const CURRENT = "Atual123!";
const NEXT = "Nova12345!";
const LINK_TOKEN = "tok-link";

const answer = (status: number, code: string | null = null): AuthAnswer => ({
  body: null,
  code,
  status,
});

const BEFORE_WRITE_CODES = [
  "auth_rate_limit_unavailable",
  "auth_challenge_unavailable",
  "auth_abuse_protection_unavailable",
  "auth_unavailable",
  "auth_email_unavailable",
];

const DOUBTFUL_ANSWERS: [string, AuthAnswer][] = [
  ["sem resposta", answer(0)],
  ["500", answer(500)],
  ["502", answer(502)],
  ["503 sem código", answer(503)],
  ["503 com código desconhecido", answer(503, "database_unavailable")],
  ["504", answer(504)],
  ["500 com código de outra falha", answer(500, "FAILED_TO_UPDATE_USER")],
];

describe("o resultado em dúvida das duas trocas de senha", () => {
  it.each(DOUBTFUL_ANSWERS)(
    "%s: as duas ficam em dúvida",
    (_name, response) => {
      expect(changeOutcome(response)).toEqual({ kind: "unconfirmed" });
      expect(resetOutcome(response)).toEqual({ kind: "unconfirmed" });
    }
  );

  it.each(BEFORE_WRITE_CODES)(
    "503 %s: a recusa veio antes de gravar e segue como falha comum",
    (code) => {
      const response = answer(503, code);
      expect(changeOutcome(response)).toEqual({
        failure: "unavailable",
        kind: "failure",
      });
      expect(resetOutcome(response)).toEqual({
        failure: "unavailable",
        kind: "failure",
      });
    }
  );

  it("429 e o desafio recusado não mudam", () => {
    for (const outcome of [changeOutcome, resetOutcome]) {
      expect(outcome(answer(429, "auth_rate_limited"))).toEqual({
        failure: "limit",
        kind: "failure",
      });
      expect(outcome(answer(403, "auth_challenge_failed"))).toEqual({
        failure: "challenge",
        kind: "failure",
      });
    }
  });

  it("a recusa por 4xx não vira dúvida", () => {
    expect(changeOutcome(answer(400, "INVALID_PASSWORD"))).toEqual({
      kind: "current-wrong",
    });
    expect(resetOutcome(answer(400, "INVALID_TOKEN"))).toEqual({
      kind: "link-invalid",
    });
    expect(changeOutcome(answer(404))).toEqual({
      failure: "unavailable",
      kind: "failure",
    });
  });
});

const field = (name: string) =>
  document.querySelector(`input[name="${name}"]`) as HTMLInputElement;
const currentField = () => field("current-password");
const nextField = () => field("new-password");
const submitButton = () =>
  document.querySelector('button[type="submit"]') as HTMLButtonElement;

async function inAct(action: () => void) {
  await act(async () => {
    action();
    await Promise.resolve();
  });
}

async function changeSend(response: AuthAnswer) {
  postAuth.mockResolvedValueOnce(response);
  fireEvent.change(currentField(), { target: { value: CURRENT } });
  fireEvent.change(nextField(), { target: { value: NEXT } });
  await inAct(() => fireEvent.click(submitButton()));
}

async function resetSend(response: AuthAnswer) {
  postAuth.mockResolvedValueOnce(response);
  fireEvent.change(screen.getByLabelText(NEW_PASSWORD_LABEL), {
    target: { value: NEXT },
  });
  await inAct(() => fireEvent.click(submitButton()));
}

beforeEach(() => {
  postAuth.mockReset();
  challengeToken.mockReset();
  challengeToken.mockResolvedValue({ token: "tok" });
  window.history.replaceState({}, "", "/redefinir-senha");
  window.localStorage.clear();
  window.sessionStorage.clear();
});

afterEach(() => {
  cleanup();
});

describe("Trocar senha em dúvida", () => {
  it.each(DOUBTFUL_ANSWERS)(
    "%s: diz que a senha nova pode já valer e nunca 'Não foi possível agora'",
    async (_name, response) => {
      render(<ChangePasswordForm />);
      await changeSend(response);
      expect(screen.getByText(CHANGE_UNCONFIRMED)).toBeTruthy();
      expect(screen.queryByText(UNAVAILABLE)).toBeNull();
      expect(currentField().value).toBe(CURRENT);
      expect(nextField().value).toBe(NEXT);
      expect(postAuth).toHaveBeenCalledTimes(1);
    }
  );

  it.each(BEFORE_WRITE_CODES)("503 %s: diz o texto de hoje", async (code) => {
    render(<ChangePasswordForm />);
    await changeSend(answer(503, code));
    expect(screen.getByText(failureText("unavailable", "other"))).toBeTruthy();
    expect(screen.queryByText(CHANGE_UNCONFIRMED)).toBeNull();
  });

  it("429 diz o texto de hoje", async () => {
    render(<ChangePasswordForm />);
    await changeSend(answer(429, "auth_rate_limited"));
    expect(screen.getByText(TOO_MANY_TRIES)).toBeTruthy();
    expect(screen.queryByText(CHANGE_UNCONFIRMED)).toBeNull();
  });

  it("dúvida e depois a senha atual recusada: erro no campo, foco nele e o aviso da dúvida à vista", async () => {
    render(<ChangePasswordForm />);
    await changeSend(answer(504));
    await changeSend(answer(400, "INVALID_PASSWORD"));
    expect(screen.getByText(CURRENT_PASSWORD_WRONG)).toBeTruthy();
    expect(document.activeElement).toBe(currentField());
    expect(screen.getByText(CHANGE_UNCONFIRMED)).toBeTruthy();
  });

  it("sem dúvida antes, a senha atual recusada mostra só o erro do campo", async () => {
    render(<ChangePasswordForm />);
    await changeSend(answer(400, "INVALID_PASSWORD"));
    expect(screen.getByText(CURRENT_PASSWORD_WRONG)).toBeTruthy();
    expect(document.activeElement).toBe(currentField());
    expect(screen.queryByText(CHANGE_UNCONFIRMED)).toBeNull();
  });

  it("depois de a troca dar certo a dúvida sai: a recusa seguinte mostra só o erro do campo", async () => {
    render(<ChangePasswordForm />);
    await changeSend(answer(500));
    await changeSend(answer(200));
    expect(screen.getByText(CHANGE_DONE)).toBeTruthy();
    expect(screen.queryByText(CHANGE_UNCONFIRMED)).toBeNull();
    await changeSend(answer(400, "INVALID_PASSWORD"));
    expect(screen.getByText(CURRENT_PASSWORD_WRONG)).toBeTruthy();
    expect(screen.queryByText(CHANGE_UNCONFIRMED)).toBeNull();
  });

  it("nada é reenviado sozinho e as senhas não vão para o armazenamento", async () => {
    render(<ChangePasswordForm />);
    await changeSend(answer(0));
    await inAct(() => undefined);
    expect(postAuth).toHaveBeenCalledTimes(1);
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
    expect(window.location.href).not.toContain(NEXT);
  });
});

describe("Redefinir senha em dúvida", () => {
  it.each(DOUBTFUL_ANSWERS)(
    "%s: diz que a senha nova pode já valer e nunca 'Não foi possível agora'",
    async (_name, response) => {
      render(<ResetPasswordForm siteKey="k" token={LINK_TOKEN} />);
      await resetSend(response);
      expect(screen.getByText(RESET_UNCONFIRMED)).toBeTruthy();
      expect(screen.queryByText(UNAVAILABLE)).toBeNull();
      expect(
        screen.getByLabelText<HTMLInputElement>(NEW_PASSWORD_LABEL).value
      ).toBe(NEXT);
      expect(postAuth).toHaveBeenCalledTimes(1);
    }
  );

  it.each(BEFORE_WRITE_CODES)("503 %s: diz o texto de hoje", async (code) => {
    render(<ResetPasswordForm siteKey="k" token={LINK_TOKEN} />);
    await resetSend(answer(503, code));
    expect(screen.getByText(failureText("unavailable", "reset"))).toBeTruthy();
    expect(screen.queryByText(RESET_UNCONFIRMED)).toBeNull();
  });

  it("na dúvida, 'Voltar para a entrada' fica sob o formulário e leva à entrada", async () => {
    render(<ResetPasswordForm siteKey="k" token={LINK_TOKEN} />);
    expect(screen.queryByRole("link", { name: BACK_TO_SIGN_IN })).toBeNull();
    await resetSend(answer(500));
    const back = screen.getByRole("link", { name: BACK_TO_SIGN_IN });
    expect(back.getAttribute("href")).toBe("/entrar");
    expect(document.querySelector("form")?.compareDocumentPosition(back)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    );
  });

  it.each(BEFORE_WRITE_CODES)(
    "503 %s: sem 'Voltar para a entrada'",
    async (code) => {
      render(<ResetPasswordForm siteKey="k" token={LINK_TOKEN} />);
      await resetSend(answer(503, code));
      expect(
        screen.getByText(failureText("unavailable", "reset"))
      ).toBeTruthy();
      expect(screen.queryByRole("link", { name: BACK_TO_SIGN_IN })).toBeNull();
    }
  );

  it("429: sem 'Voltar para a entrada'", async () => {
    render(<ResetPasswordForm siteKey="k" token={LINK_TOKEN} />);
    await resetSend(answer(429, "auth_rate_limited"));
    expect(screen.getByText(TOO_MANY_TRIES)).toBeTruthy();
    expect(screen.queryByRole("link", { name: BACK_TO_SIGN_IN })).toBeNull();
  });

  it("dúvida e depois outro aviso: o link some", async () => {
    render(<ResetPasswordForm siteKey="k" token={LINK_TOKEN} />);
    await resetSend(answer(500));
    await resetSend(answer(429, "auth_rate_limited"));
    expect(screen.queryByText(RESET_UNCONFIRMED)).toBeNull();
    expect(screen.queryByRole("link", { name: BACK_TO_SIGN_IN })).toBeNull();
  });

  it("dúvida e depois o link recusado: a tela do link diz que a senha nova pode já valer, com os botões de sempre", async () => {
    render(<ResetPasswordForm siteKey="k" token={LINK_TOKEN} />);
    await resetSend(answer(0));
    await resetSend(answer(400, "INVALID_TOKEN"));
    expect(screen.getByText(RESET_LINK_GONE_AFTER_DOUBT)).toBeTruthy();
    expect(screen.queryByText(RESET_LINK_INVALID)).toBeNull();
    expect(screen.getByRole("link", { name: ASK_NEW_LINK })).toBeTruthy();
    expect(screen.getByRole("link", { name: BACK_TO_SIGN_IN })).toBeTruthy();
  });

  it("sem dúvida antes, o link recusado diz o texto de hoje", async () => {
    render(<ResetPasswordForm siteKey="k" token={LINK_TOKEN} />);
    await resetSend(answer(400, "INVALID_TOKEN"));
    expect(screen.getByText(RESET_LINK_INVALID)).toBeTruthy();
    expect(screen.queryByText(RESET_LINK_GONE_AFTER_DOUBT)).toBeNull();
  });

  it("dúvida e depois o sucesso: a tela de pronto", async () => {
    render(<ResetPasswordForm siteKey="k" token={LINK_TOKEN} />);
    await resetSend(answer(502));
    await resetSend(answer(200));
    expect(screen.getByText(RESET_DONE)).toBeTruthy();
  });

  it("nada é reenviado sozinho e a senha não vai para o armazenamento nem para o endereço", async () => {
    render(<ResetPasswordForm siteKey="k" token={LINK_TOKEN} />);
    await resetSend(answer(500));
    await inAct(() => undefined);
    expect(postAuth).toHaveBeenCalledTimes(1);
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
    expect(window.location.href).not.toContain(NEXT);
  });
});

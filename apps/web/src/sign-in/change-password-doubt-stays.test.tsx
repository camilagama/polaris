// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthAnswer } from "./password-model";
import {
  CHANGE_DONE,
  CHANGE_UNCONFIRMED,
  CURRENT_PASSWORD_WRONG,
  changePausedText,
  failureText,
  newPasswordText,
  PASSWORD_REQUIRED,
  TOO_MANY_TRIES,
} from "./password-texts";

const postAuth = vi.hoisted(() => vi.fn());

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

vi.mock("./password-model", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./password-model")>()),
  postAuth,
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

const CURRENT = "Atual123!";
const NEXT = "Nova12345!";

const answer = (
  status: number,
  code: string | null = null,
  body: AuthAnswer["body"] = null
): AuthAnswer => ({ body, code, status });

const field = (name: string) =>
  document.querySelector(`input[name="${name}"]`) as HTMLInputElement;
const currentField = () => field("current-password");
const nextField = () => field("new-password");
const submitButton = () =>
  document.querySelector('button[type="submit"]') as HTMLButtonElement;
const alertOf = (text: string) =>
  screen.getByText(text).closest('[role="alert"]') as HTMLElement;
const doubtAlerts = () => screen.queryAllByText(CHANGE_UNCONFIRMED);

async function inAct(action: () => void) {
  await act(async () => {
    action();
    await Promise.resolve();
  });
}

function fill(current: string, next: string) {
  fireEvent.change(currentField(), { target: { value: current } });
  fireEvent.change(nextField(), { target: { value: next } });
}

async function send(response?: AuthAnswer) {
  if (response) {
    postAuth.mockResolvedValueOnce(response);
  }
  await inAct(() => fireEvent.click(submitButton()));
}

async function sendFilled(response: AuthAnswer) {
  fill(CURRENT, NEXT);
  await send(response);
}

async function inDoubt() {
  render(<ChangePasswordForm />);
  await sendFilled(answer(504));
  expect(doubtAlerts()).toHaveLength(1);
}

beforeEach(() => {
  postAuth.mockReset();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Trocar senha: a dúvida continua à vista", () => {
  it("dúvida e depois a pausa: o aviso da pausa leva o foco e o da dúvida fica junto, uma vez só", async () => {
    vi.useFakeTimers({
      now: new Date("2026-12-01T12:00:00.000Z"),
      toFake: ["Date", "setTimeout", "clearTimeout"],
    });
    await inDoubt();
    await sendFilled(
      answer(429, "auth_login_locked", { retryAfterSeconds: 900 })
    );
    expect(document.activeElement).toBe(alertOf(changePausedText(15)));
    expect(doubtAlerts()).toHaveLength(1);
    expect(document.activeElement).not.toBe(alertOf(CHANGE_UNCONFIRMED));
  });

  it("a pausa termina sozinha: o aviso dela some e o da dúvida continua", async () => {
    vi.useFakeTimers({
      now: new Date("2026-12-01T12:00:00.000Z"),
      toFake: ["Date", "setTimeout", "clearTimeout"],
    });
    await inDoubt();
    await sendFilled(
      answer(429, "auth_login_locked", { retryAfterSeconds: 900 })
    );
    await inAct(() => vi.advanceTimersByTime(899_000));
    expect(screen.queryByText(changePausedText(15))).not.toBeNull();
    await inAct(() => vi.advanceTimersByTime(1000));
    expect(screen.queryByText(changePausedText(15))).toBeNull();
    expect(doubtAlerts()).toHaveLength(1);
  });

  it("dúvida e depois uma falha comum: o aviso da falha leva o foco e o da dúvida fica junto", async () => {
    await inDoubt();
    await sendFilled(answer(429, "auth_rate_limited"));
    expect(document.activeElement).toBe(alertOf(TOO_MANY_TRIES));
    expect(doubtAlerts()).toHaveLength(1);
  });

  it("dúvida e depois um 5xx de antes de gravar: o texto da falha e o da dúvida", async () => {
    await inDoubt();
    await sendFilled(answer(503, "auth_unavailable"));
    const text = failureText("unavailable", "other");
    expect(document.activeElement).toBe(alertOf(text));
    expect(doubtAlerts()).toHaveLength(1);
  });

  it("dúvida e depois o desafio recusado: o texto do desafio e o da dúvida", async () => {
    await inDoubt();
    await sendFilled(answer(403, "auth_challenge_failed"));
    const text = failureText("challenge", "other");
    expect(document.activeElement).toBe(alertOf(text));
    expect(doubtAlerts()).toHaveLength(1);
  });

  it("dúvida e depois a senha nova recusada: erro no campo, foco nele e o aviso da dúvida sem foco", async () => {
    await inDoubt();
    await send(answer(400, "password_invalid_unicode"));
    expect(
      screen.getByText(newPasswordText("invalid_characters"))
    ).toBeTruthy();
    expect(document.activeElement).toBe(nextField());
    expect(doubtAlerts()).toHaveLength(1);
  });

  it("dúvida e depois a senha atual vazia barrada na tela: erro no campo, foco nele e a dúvida à vista", async () => {
    await inDoubt();
    fill("", NEXT);
    await send();
    expect(screen.getByText(PASSWORD_REQUIRED)).toBeTruthy();
    expect(document.activeElement).toBe(currentField());
    expect(doubtAlerts()).toHaveLength(1);
    expect(postAuth).toHaveBeenCalledTimes(1);
  });

  it("dúvida e depois a nova senha fora da regra barrada na tela: foco na nova e a dúvida à vista", async () => {
    await inDoubt();
    fill(CURRENT, "abc");
    await send();
    expect(nextField().getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(nextField());
    expect(doubtAlerts()).toHaveLength(1);
    expect(postAuth).toHaveBeenCalledTimes(1);
  });

  it("dúvida e depois a senha atual recusada: continua um aviso da dúvida só", async () => {
    await inDoubt();
    await sendFilled(answer(400, "INVALID_PASSWORD"));
    expect(screen.getByText(CURRENT_PASSWORD_WRONG)).toBeTruthy();
    expect(document.activeElement).toBe(currentField());
    expect(doubtAlerts()).toHaveLength(1);
  });

  it("dúvida e depois outra dúvida: um aviso só, com o foco de hoje", async () => {
    await inDoubt();
    await send(answer(0));
    expect(doubtAlerts()).toHaveLength(1);
    expect(document.activeElement).toBe(alertOf(CHANGE_UNCONFIRMED));
  });

  it("dúvida, troca que dá certo e nova recusa: sem o aviso da dúvida", async () => {
    await inDoubt();
    await send(answer(200));
    expect(screen.getByText(CHANGE_DONE)).toBeTruthy();
    expect(doubtAlerts()).toHaveLength(0);
    await sendFilled(answer(429, "auth_rate_limited"));
    expect(screen.getByText(TOO_MANY_TRIES)).toBeTruthy();
    expect(doubtAlerts()).toHaveLength(0);
  });

  it("dúvida, troca que dá certo e senha nova recusada: sem o aviso da dúvida", async () => {
    await inDoubt();
    await send(answer(200));
    await sendFilled(answer(400, "password_invalid_unicode"));
    expect(
      screen.getByText(newPasswordText("invalid_characters"))
    ).toBeTruthy();
    expect(doubtAlerts()).toHaveLength(0);
  });

  it.each([
    ["conta do Google", answer(400, "CREDENTIAL_ACCOUNT_NOT_FOUND")],
    ["login antigo", answer(403, "fresh_session_required")],
    ["sessão encerrada", answer(401)],
  ])("%s depois da dúvida: sem o aviso da dúvida", async (_name, response) => {
    render(<ChangePasswordForm />);
    await sendFilled(answer(504));
    await send(response);
    expect(doubtAlerts()).toHaveLength(0);
  });

  it.each([
    ["429", answer(429, "auth_rate_limited"), TOO_MANY_TRIES],
    [
      "5xx de antes de gravar",
      answer(503, "auth_unavailable"),
      failureText("unavailable", "other"),
    ],
    [
      "desafio recusado",
      answer(403, "auth_challenge_failed"),
      failureText("challenge", "other"),
    ],
    [
      "senha nova recusada",
      answer(400, "password_invalid_unicode"),
      newPasswordText("invalid_characters"),
    ],
  ])("sem dúvida antes, %s fica como hoje", async (_name, response, text) => {
    render(<ChangePasswordForm />);
    await sendFilled(response);
    expect(screen.getByText(text)).toBeTruthy();
    expect(doubtAlerts()).toHaveLength(0);
  });

  it("sem dúvida antes, o campo vazio barrado na tela fica como hoje", async () => {
    render(<ChangePasswordForm />);
    fill("", NEXT);
    await send();
    expect(screen.getByText(PASSWORD_REQUIRED)).toBeTruthy();
    expect(doubtAlerts()).toHaveLength(0);
  });
});

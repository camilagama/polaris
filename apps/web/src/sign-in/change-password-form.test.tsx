// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ACCOUNT_HREF,
  ACCOUNT_LABEL,
  tabHref,
} from "../app-shell/navigation-model";
import { signInPath } from "../lib/sign-in-path";
import type { EntryMethods } from "./entry-methods";
import {
  type AuthAnswer,
  type CommonFailure,
  changeOutcome,
  type NewPasswordProblem,
} from "./password-model";
import {
  CHANGE_BUTTON,
  CHANGE_DONE,
  CHANGE_NO_PASSWORD,
  CHANGE_RECENT_BUTTON,
  CHANGE_RECENT_REQUIRED,
  CURRENT_PASSWORD_WRONG,
  changeCancelLabel,
  changePausedText,
  failureText,
  HIDE_PASSWORD_LABEL,
  newPasswordText,
  PAGE_LOADING,
  PAGE_UNAVAILABLE,
  PASSWORD_REQUIRED,
  SHOW_PASSWORD_LABEL,
  TRY_AGAIN,
} from "./password-texts";

const postAuth = vi.hoisted(() => vi.fn());
const retry = vi.hoisted(() => vi.fn());
const logoutStart = vi.hoisted(() => vi.fn());
const logoutState = vi.hoisted(() => ({
  blocked: null as readonly { total: number }[] | null,
  destinations: [] as string[],
}));
const entryMethods = vi.hoisted(() => ({
  current: { state: "loading" } as EntryMethods,
}));

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

vi.mock("./password-model", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./password-model")>()),
  postAuth,
}));

vi.mock("./entry-methods", () => ({
  useEntryMethods: () => ({ methods: entryMethods.current, retry }),
}));

vi.mock("../offline/runtime/logout-control", () => ({
  useLogout: (destination: string) => {
    logoutState.destinations.push(destination);
    return {
      blocked: logoutState.blocked,
      busy: false,
      cancel: vi.fn(),
      discard: vi.fn(),
      message: null,
      showAttention: vi.fn(),
      start: logoutStart,
    };
  },
}));

vi.mock("../app-shell/session-ended-notice", () => ({
  SessionEndedNotice: ({ returnTo }: { returnTo?: string }) => (
    <div data-return={returnTo} data-testid="session-ended" />
  ),
}));

vi.mock("../offline/logout-dialog", () => ({
  LogoutDialog: () => <div data-testid="logout-dialog" />,
}));

vi.mock("../app-shell/not-found-page", () => ({
  NotFoundPage: ({ pathname }: { pathname: string }) => (
    <div data-pathname={pathname} data-testid="not-found" />
  ),
}));

const { ChangePasswordForm, ChangePasswordPage } = await import(
  "./change-password-page"
);

const CURRENT = "Atual123!";
const NEXT = "Nova12345!";
const ACCOUNT_SECURITY_PATH = tabHref("account", "senha");

const answer = (
  status: number,
  code: string | null = null,
  body: Record<string, unknown> | null = null
): AuthAnswer => ({ body, code, status });

const deferred = <T,>() => {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

const field = (name: string) =>
  document.querySelector(`input[name="${name}"]`) as HTMLInputElement;
const currentField = () => field("current-password");
const nextField = () => field("new-password");
const submitButton = () =>
  document.querySelector('button[type="submit"]') as HTMLButtonElement;
const passwordFields = () =>
  document.querySelectorAll('input[type="password"], input[type="text"]');

function type(input: HTMLInputElement, value: string) {
  fireEvent.change(input, { target: { value } });
}

function fill(current: string, next: string) {
  type(currentField(), current);
  type(nextField(), next);
}

async function inAct(action: () => void) {
  await act(async () => {
    action();
    await Promise.resolve();
  });
}

async function send() {
  await inAct(() => fireEvent.click(submitButton()));
}

async function sendAnswering(response: AuthAnswer) {
  postAuth.mockResolvedValueOnce(response);
  fill(CURRENT, NEXT);
  await send();
}

function policyProblemText(code: string, problem: NewPasswordProblem) {
  expect(changeOutcome(answer(400, code))).toEqual({
    kind: "password",
    problem,
  });
  return newPasswordText(problem);
}

function failureOf(response: AuthAnswer, failure: CommonFailure) {
  expect(changeOutcome(response)).toEqual({ failure, kind: "failure" });
  return failureText(failure, "other");
}

beforeEach(() => {
  postAuth.mockReset();
  retry.mockReset();
  logoutStart.mockReset();
  logoutState.blocked = null;
  logoutState.destinations = [];
  entryMethods.current = { state: "loading" };
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("trocar a senha dentro do app: o envio local", () => {
  it("a senha atual vazia mostra o aviso, foca a atual e não chama o servidor", async () => {
    render(<ChangePasswordForm />);
    type(nextField(), NEXT);
    await send();
    expect(screen.getByText(PASSWORD_REQUIRED)).toBeTruthy();
    expect(document.activeElement).toBe(currentField());
    expect(postAuth).not.toHaveBeenCalled();
  });

  it("a nova senha sem os requisitos marca o campo, foca a nova e não chama o servidor", async () => {
    render(<ChangePasswordForm />);
    fill(CURRENT, "abc");
    await send();
    expect(nextField().getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(nextField());
    expect(postAuth).not.toHaveBeenCalled();
  });
});

describe("trocar a senha dentro do app: as respostas do servidor", () => {
  it("trocou: manda as duas senhas, sem desafio, limpa os campos e o formulário continua", async () => {
    render(<ChangePasswordForm />);
    await sendAnswering(answer(200));
    expect(postAuth).toHaveBeenCalledTimes(1);
    expect(postAuth.mock.calls[0]).toEqual([
      "/api/auth/change-password",
      { currentPassword: CURRENT, newPassword: NEXT },
    ]);
    expect(screen.getByText(CHANGE_DONE)).toBeTruthy();
    expect(currentField().value).toBe("");
    expect(nextField().value).toBe("");
  });

  it("a senha atual errada limpa só a atual, mantém a nova e foca a atual", async () => {
    render(<ChangePasswordForm />);
    await sendAnswering(answer(400, "INVALID_PASSWORD"));
    expect(screen.getByText(CURRENT_PASSWORD_WRONG)).toBeTruthy();
    expect(currentField().value).toBe("");
    expect(nextField().value).toBe(NEXT);
    expect(document.activeElement).toBe(currentField());
  });

  it("a política que recusa a nova mostra o problema, mantém a atual e foca a nova", async () => {
    render(<ChangePasswordForm />);
    await sendAnswering(answer(400, "password_invalid_unicode"));
    expect(
      screen.getByText(
        policyProblemText("password_invalid_unicode", "invalid_characters")
      )
    ).toBeTruthy();
    expect(currentField().value).toBe(CURRENT);
    expect(document.activeElement).toBe(nextField());
  });

  it("a pausa liga o botão desligado nomeando a linha, não envia e acaba sozinha no prazo", async () => {
    vi.useFakeTimers({
      now: new Date("2026-12-01T12:00:00.000Z"),
      toFake: ["Date", "setTimeout", "clearTimeout"],
    });
    render(<ChangePasswordForm />);
    await sendAnswering(
      answer(429, "auth_login_locked", { retryAfterSeconds: 900 })
    );
    const alert = screen
      .getByText(changePausedText(15))
      .closest('[role="alert"]') as HTMLElement;
    expect(alert.id).not.toBe("");
    expect(currentField().value).toBe("");
    expect(submitButton().getAttribute("aria-disabled")).toBe("true");
    expect(
      (submitButton().getAttribute("aria-describedby") ?? "").split(" ")
    ).toContain(alert.id);
    postAuth.mockClear();
    fill(CURRENT, NEXT);
    await send();
    await inAct(() =>
      fireEvent.submit(submitButton().closest("form") as HTMLFormElement)
    );
    expect(postAuth).not.toHaveBeenCalled();
    await inAct(() => vi.advanceTimersByTime(899_000));
    expect(screen.queryByText(changePausedText(15))).not.toBeNull();
    await inAct(() => vi.advanceTimersByTime(1000));
    expect(screen.queryByText(changePausedText(15))).toBeNull();
    expect(submitButton().getAttribute("aria-disabled")).toBeNull();
  });

  it("a conta do Google não vê o formulário: só o aviso e o Cancelar para Minha conta", async () => {
    render(<ChangePasswordForm />);
    await sendAnswering(answer(400, "CREDENTIAL_ACCOUNT_NOT_FOUND"));
    expect(screen.getByText(CHANGE_NO_PASSWORD)).toBeTruthy();
    expect(passwordFields()).toHaveLength(0);
    expect(screen.queryByRole("button", { name: CHANGE_BUTTON })).toBeNull();
    const cancel = screen.getByRole("link", {
      name: changeCancelLabel(ACCOUNT_LABEL),
    });
    expect(cancel.getAttribute("href")).toBe(ACCOUNT_HREF);
  });

  it("o login velho esconde o formulário e Entrar de novo sai pela fila protegida, voltando à aba Senha", async () => {
    render(<ChangePasswordForm />);
    await sendAnswering(answer(403, "fresh_session_required"));
    expect(screen.getByText(CHANGE_RECENT_REQUIRED)).toBeTruthy();
    expect(passwordFields()).toHaveLength(0);
    expect(screen.queryByRole("button", { name: CHANGE_BUTTON })).toBeNull();
    expect(screen.queryByTestId("logout-dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: CHANGE_RECENT_BUTTON }));
    expect(logoutStart).toHaveBeenCalledTimes(1);
    expect(logoutState.destinations).toContain(
      signInPath({ reason: "recente", returnTo: ACCOUNT_SECURITY_PATH })
    );
  });

  it("com trabalho guardado no aparelho o login velho mostra o diálogo de sair", async () => {
    logoutState.blocked = [{ total: 2 }];
    render(<ChangePasswordForm />);
    await sendAnswering(answer(403, "fresh_session_required"));
    expect(screen.getByTestId("logout-dialog")).toBeTruthy();
  });

  it("a sessão encerrada mostra o aviso de volta à aba Senha e limpa as duas senhas", async () => {
    render(<ChangePasswordForm />);
    await sendAnswering(answer(401, "session_required"));
    expect(screen.getByTestId("session-ended").dataset.return).toBe(
      ACCOUNT_SECURITY_PATH
    );
    expect(currentField().value).toBe("");
    expect(nextField().value).toBe("");
  });

  it("outra falha mostra o texto da falha e mantém as duas senhas digitadas", async () => {
    render(<ChangePasswordForm />);
    const failure = answer(500);
    await sendAnswering(failure);
    expect(screen.getByText(failureOf(failure, "unavailable"))).toBeTruthy();
    expect(currentField().value).toBe(CURRENT);
    expect(nextField().value).toBe(NEXT);
  });
});

describe("trocar a senha dentro do app: o envio duplo e as senhas à vista", () => {
  it("um segundo envio com o primeiro em andamento não chama o servidor", async () => {
    render(<ChangePasswordForm />);
    const first = deferred<AuthAnswer>();
    postAuth.mockReturnValueOnce(first.promise);
    fill(CURRENT, NEXT);
    await send();
    expect(postAuth).toHaveBeenCalledTimes(1);
    await inAct(() =>
      fireEvent.submit(submitButton().closest("form") as HTMLFormElement)
    );
    expect(postAuth).toHaveBeenCalledTimes(1);
    await inAct(() => first.resolve(answer(200)));
    expect(screen.getByText(CHANGE_DONE)).toBeTruthy();
  });

  it("as duas senhas voltam a ficar escondidas a cada envio", async () => {
    render(<ChangePasswordForm />);
    const [showCurrent, showNext] = screen.getAllByRole("button", {
      name: SHOW_PASSWORD_LABEL,
    });
    fireEvent.click(showCurrent as HTMLElement);
    fireEvent.click(showNext as HTMLElement);
    expect(currentField().type).toBe("text");
    expect(nextField().type).toBe("text");
    expect(
      screen.getAllByRole("button", { name: HIDE_PASSWORD_LABEL })
    ).toHaveLength(2);
    postAuth.mockResolvedValueOnce(answer(500));
    fill(CURRENT, NEXT);
    await send();
    expect(currentField().type).toBe("password");
    expect(nextField().type).toBe("password");
  });
});

describe("a página Trocar senha", () => {
  it("carregando mostra o aviso e nenhum formulário", () => {
    entryMethods.current = { state: "loading" };
    render(<ChangePasswordPage />);
    expect(screen.getByText(PAGE_LOADING)).toBeTruthy();
    expect(passwordFields()).toHaveLength(0);
  });

  it("sem resposta diz que não abriu e o Tentar novamente chama retry", () => {
    entryMethods.current = { state: "unavailable" };
    render(<ChangePasswordPage />);
    expect(screen.getByText(PAGE_UNAVAILABLE)).toBeTruthy();
    expect(passwordFields()).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: TRY_AGAIN }));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("com a senha desligada a página não existe", () => {
    entryMethods.current = { state: "off" };
    window.history.pushState({}, "", "/conta/senha");
    render(<ChangePasswordPage />);
    expect(screen.getByTestId("not-found").dataset.pathname).toBe(
      "/conta/senha"
    );
    expect(passwordFields()).toHaveLength(0);
  });

  it("com a senha ligada mostra o formulário", () => {
    entryMethods.current = { google: true, siteKey: "k", state: "ready" };
    render(<ChangePasswordPage />);
    expect(currentField()).toBeTruthy();
    expect(nextField()).toBeTruthy();
    expect(screen.queryByTestId("not-found")).toBeNull();
  });
});

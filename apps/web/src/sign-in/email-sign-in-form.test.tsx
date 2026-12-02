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
import { emailProblem, signInOutcome } from "./password-model";
import {
  CREATE_ACCOUNT_LINK,
  EMAIL_LABEL,
  emailText,
  FORGOT_PASSWORD_LINK,
  failureText,
  GOOGLE_ACCOUNT_HELP,
  INCORRECT_CREDENTIALS,
  PASSWORD_LABEL,
  PASSWORD_REQUIRED,
  pausedText,
  SIGN_IN_BUTTON,
  SIGN_IN_BUTTON_PENDING,
} from "./password-texts";

const mocks = vi.hoisted(() => ({
  challengeToken: vi.fn(),
  postAuth: vi.fn(),
}));

vi.mock("./turnstile", () => {
  const challenge = {
    containerRef: { current: null },
    getToken: vi.fn(),
    retry: vi.fn(),
    state: "idle",
  };
  return {
    challengeToken: mocks.challengeToken,
    useChallenge: () => challenge,
  };
});

vi.mock("./password-model", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./password-model")>()),
  postAuth: mocks.postAuth,
}));

interface Answer {
  body: Record<string, unknown> | null;
  code: string | null;
  status: number;
}

const answer = (
  status: number,
  code: string | null = null,
  body: Record<string, unknown> | null = null
): Answer => ({ body, code, status });

const PASSWORD = "segredo123";
const SIGN_IN_PATH = "/api/auth/sign-in/email";
const LOCKED = answer(429, "auth_login_locked", { retryAfterSeconds: 120 });

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function lockedMinutes(locked: Answer): number {
  const outcome = signInOutcome(locked);
  if (outcome.kind !== "locked") {
    throw new Error("a resposta de teste devia ser a pausa");
  }
  return outcome.retryAfterSeconds / 60;
}

function failureOf(failed: Answer) {
  const outcome = signInOutcome(failed);
  if (outcome.kind !== "failure") {
    throw new Error("a resposta de teste devia ser uma falha");
  }
  return outcome.failure;
}

function mount() {
  const onSignedIn = vi.fn();
  const onUnverified = vi.fn();
  const view = render(
    <EmailSignInForm
      disabled={false}
      onSignedIn={onSignedIn}
      onUnverified={onUnverified}
      siteKey={null}
    />
  );
  return { ...view, onSignedIn, onUnverified };
}

const emailField = () => screen.getByLabelText(EMAIL_LABEL) as HTMLInputElement;
const passwordField = () =>
  screen.getByLabelText(PASSWORD_LABEL) as HTMLInputElement;
const submitButton = () =>
  screen.getByRole("button", {
    name: new RegExp(`^(${SIGN_IN_BUTTON}|${SIGN_IN_BUTTON_PENDING})$`, "u"),
  }) as HTMLButtonElement;
const form = () => screen.getByRole("form", { name: SIGN_IN_BUTTON });
const region = (container: HTMLElement) =>
  container.querySelector('[data-slot="progressive"]');

const typeEmail = (value: string) =>
  fireEvent.change(emailField(), { target: { value } });
const typePassword = (value: string) =>
  fireEvent.change(passwordField(), { target: { value } });
const submit = () =>
  act(() => {
    fireEvent.submit(form());
    return Promise.resolve();
  });

function fill(email: string, password = PASSWORD) {
  typeEmail(email);
  typePassword(password);
}

beforeEach(() => {
  mocks.challengeToken.mockResolvedValue({ token: "tok" });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.resetAllMocks();
});

describe("a senha abre depois do e-mail, sem perguntar ao servidor", () => {
  it("a senha já está no documento e fechada; um e-mail completo a abre e traz o Esqueci a senha", () => {
    const { container } = mount();
    expect(passwordField().type).toBe("password");
    expect(region(container)?.hasAttribute("data-open")).toBe(false);
    // beside the password label, inside the closed region: out of the Tab order and of the screen reader with it
    expect(
      region(container)?.contains(screen.getByText(FORGOT_PASSWORD_LINK))
    ).toBe(true);
    expect(
      screen
        .getByRole("link", { name: CREATE_ACCOUNT_LINK })
        .getAttribute("href")
    ).toBe("/criar-conta");

    typeEmail("ana@loja.com");

    expect(region(container)?.hasAttribute("data-open")).toBe(true);
    expect(
      screen
        .getByRole("link", { name: FORGOT_PASSWORD_LINK })
        .getAttribute("href")
    ).toBe("/esqueci-a-senha");
    expect(
      screen
        .getByRole("link", { name: CREATE_ACCOUNT_LINK })
        .getAttribute("href")
    ).toBe("/criar-conta");
    expect(mocks.postAuth).not.toHaveBeenCalled();
    expect(mocks.challengeToken).not.toHaveBeenCalled();
  });
});

describe("a validação local não chama o servidor", () => {
  it("e-mail incompleto mostra o erro do e-mail, foca o e-mail e não chama o desafio nem o servidor", async () => {
    mount();
    fill("ana@loja");
    await submit();

    const problem = emailText(emailProblem("ana@loja"));
    expect(problem).not.toBeNull();
    expect(screen.getByText(problem as string)).toBeTruthy();
    expect(document.activeElement).toBe(emailField());
    expect(mocks.challengeToken).not.toHaveBeenCalled();
    expect(mocks.postAuth).not.toHaveBeenCalled();
  });

  it("senha vazia com e-mail certo mostra Digite a senha, foca a senha e não chama o servidor", async () => {
    mount();
    typeEmail("ana@loja.com");
    await submit();

    expect(screen.getByText(PASSWORD_REQUIRED)).toBeTruthy();
    expect(document.activeElement).toBe(passwordField());
    expect(mocks.challengeToken).not.toHaveBeenCalled();
    expect(mocks.postAuth).not.toHaveBeenCalled();
  });
});

describe("entrou", () => {
  it("pede o desafio uma vez, manda o e-mail, lembra de mim e deixa o botão pendente", async () => {
    mocks.postAuth.mockResolvedValue(answer(200));
    const { onSignedIn, onUnverified } = mount();
    fill("ana@loja.com");
    await submit();

    expect(mocks.challengeToken).toHaveBeenCalledTimes(1);
    expect(mocks.postAuth).toHaveBeenCalledTimes(1);
    expect(mocks.postAuth).toHaveBeenCalledWith(
      SIGN_IN_PATH,
      { email: "ana@loja.com", password: PASSWORD, rememberMe: true },
      { turnstileToken: "tok" }
    );
    expect(onSignedIn).toHaveBeenCalledTimes(1);
    expect(onUnverified).not.toHaveBeenCalled();
    expect(passwordField().value).toBe("");
    expect(submitButton().textContent).toBe(SIGN_IN_BUTTON_PENDING);
  });
});

describe("senha errada e e-mail sem conta dão a mesma linha", () => {
  it("limpa a senha, mantém o e-mail, mostra a ajuda do Google e foca a senha", async () => {
    mocks.postAuth.mockResolvedValue(answer(401));
    const { onSignedIn, onUnverified } = mount();
    fill("ana@loja.com");
    await submit();

    expect(screen.getByRole("alert").textContent).toBe(
      `${INCORRECT_CREDENTIALS}${GOOGLE_ACCOUNT_HELP}`
    );
    expect(emailField().value).toBe("ana@loja.com");
    expect(passwordField().value).toBe("");
    expect(document.activeElement).toBe(passwordField());
    expect(submitButton().textContent).toBe(SIGN_IN_BUTTON);
    expect(onSignedIn).not.toHaveBeenCalled();
    expect(onUnverified).not.toHaveBeenCalled();
  });

  it("o código INVALID_EMAIL_OR_PASSWORD também dá a mesma linha", async () => {
    mocks.postAuth.mockResolvedValue(answer(400, "INVALID_EMAIL_OR_PASSWORD"));
    mount();
    fill("ninguem@loja.com");
    await submit();

    expect(screen.getByRole("alert").textContent).toBe(
      `${INCORRECT_CREDENTIALS}${GOOGLE_ACCOUNT_HELP}`
    );
  });
});

describe("e-mail não confirmado", () => {
  it("avisa a página com o e-mail, esvazia a senha e não mostra alerta", async () => {
    mocks.postAuth.mockResolvedValue(answer(403, "EMAIL_NOT_VERIFIED"));
    const { onSignedIn, onUnverified } = mount();
    fill("ana@loja.com");
    await submit();

    expect(onUnverified).toHaveBeenCalledTimes(1);
    expect(onUnverified).toHaveBeenCalledWith("ana@loja.com");
    expect(onSignedIn).not.toHaveBeenCalled();
    expect(passwordField().value).toBe("");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(submitButton().textContent).toBe(SIGN_IN_BUTTON);
  });
});

describe("a pausa vale só para aquele e-mail", () => {
  beforeEach(() => {
    vi.useFakeTimers({
      now: new Date("2026-03-10T12:00:00Z"),
      toFake: ["Date", "setTimeout", "clearTimeout"],
    });
  });

  it("desliga o Entrar para o e-mail pausado, volta com outro e-mail e acaba sozinha no prazo", async () => {
    mocks.postAuth.mockResolvedValue(LOCKED);
    mount();
    fill("ana@loja.com");
    await submit();

    const line = pausedText(lockedMinutes(LOCKED));
    expect(screen.getByText(line)).toBeTruthy();
    expect(submitButton().disabled).toBe(true);
    expect(passwordField().value).toBe("");

    typeEmail("outra@loja.com");
    expect(screen.queryByText(line)).toBeNull();
    expect(submitButton().disabled).toBe(false);

    typeEmail("ANA@LOJA.COM");
    expect(screen.getByText(line)).toBeTruthy();
    expect(submitButton().disabled).toBe(true);

    const lockMs = lockedMinutes(LOCKED) * 60 * 1000;
    act(() => {
      vi.advanceTimersByTime(lockMs - 1);
    });
    expect(screen.getByText(line)).toBeTruthy();
    expect(submitButton().disabled).toBe(true);

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.queryByText(line)).toBeNull();
    expect(submitButton().disabled).toBe(false);
  });

  it("o mesmo e-mail com o acento decomposto e em maiúsculas continua pausado; outro e-mail não", async () => {
    const composed = "jo\u00e3o@loja.com";
    const decomposed = "joa\u0303o@loja.com";
    expect(decomposed).not.toBe(composed);
    expect(decomposed.normalize("NFC")).toBe(composed);

    mocks.postAuth.mockResolvedValue(LOCKED);
    mount();
    fill(composed);
    await submit();

    const line = pausedText(lockedMinutes(LOCKED));
    expect(screen.getByText(line)).toBeTruthy();
    expect(submitButton().disabled).toBe(true);

    typeEmail(decomposed);
    expect(screen.getByText(line)).toBeTruthy();
    expect(submitButton().disabled).toBe(true);

    typeEmail(decomposed.toUpperCase());
    expect(screen.getByText(line)).toBeTruthy();
    expect(submitButton().disabled).toBe(true);

    typeEmail("jose@loja.com");
    expect(screen.queryByText(line)).toBeNull();
    expect(submitButton().disabled).toBe(false);
  });

  it("um envio com a pausa ligada não faz nada", async () => {
    mocks.postAuth.mockResolvedValue(LOCKED);
    mount();
    fill("ana@loja.com");
    await submit();
    expect(mocks.postAuth).toHaveBeenCalledTimes(1);

    typePassword(PASSWORD);
    await submit();

    expect(mocks.challengeToken).toHaveBeenCalledTimes(1);
    expect(mocks.postAuth).toHaveBeenCalledTimes(1);
  });
});

describe("falha do servidor e do desafio", () => {
  it("uma resposta 500 mostra a falha e devolve o botão", async () => {
    const failed = answer(500);
    mocks.postAuth.mockResolvedValue(failed);
    mount();
    fill("ana@loja.com");
    await submit();

    expect(screen.getByRole("alert").textContent).toBe(
      failureText(failureOf(failed), "sign-in")
    );
    expect(submitButton().textContent).toBe(SIGN_IN_BUTTON);
  });

  it.each(["blocked", "challenge"] as const)(
    "o desafio que falha (%s) mostra a falha, devolve o botão e não chama o servidor",
    async (failure) => {
      mocks.challengeToken.mockResolvedValue({ failure });
      mount();
      fill("ana@loja.com");
      await submit();

      expect(mocks.challengeToken).toHaveBeenCalledTimes(1);
      expect(screen.getByRole("alert").textContent).toBe(
        failureText(failure, "sign-in")
      );
      expect(submitButton().textContent).toBe(SIGN_IN_BUTTON);
      expect(mocks.postAuth).not.toHaveBeenCalled();
    }
  );
});

describe("envio duplo", () => {
  it("um segundo envio com o primeiro pendente não pede outro desafio nem outro servidor", async () => {
    const pendingAnswer = deferred<Answer>();
    mocks.postAuth.mockReturnValue(pendingAnswer.promise);
    mount();
    fill("ana@loja.com");
    await submit();
    expect(submitButton().textContent).toBe(SIGN_IN_BUTTON_PENDING);

    await submit();

    expect(mocks.challengeToken).toHaveBeenCalledTimes(1);
    expect(mocks.postAuth).toHaveBeenCalledTimes(1);

    await act(() => {
      pendingAnswer.resolve(answer(200));
      return Promise.resolve();
    });
  });
});

describe("a senha volta a ficar escondida", () => {
  it("a cada envio", async () => {
    mocks.postAuth.mockResolvedValue(answer(401));
    mount();
    fill("ana@loja.com");
    fireEvent.click(screen.getByRole("button", { name: "Mostrar senha" }));
    expect(passwordField().type).toBe("text");

    await submit();

    expect(passwordField().type).toBe("password");
  });

  it("quando o e-mail é apagado", () => {
    mount();
    fill("ana@loja.com");
    fireEvent.click(screen.getByRole("button", { name: "Mostrar senha" }));
    expect(passwordField().type).toBe("text");

    typeEmail("");

    expect(passwordField().type).toBe("password");
  });
});

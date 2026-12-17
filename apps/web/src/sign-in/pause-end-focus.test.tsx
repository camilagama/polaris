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
  CHANGE_BUTTON,
  changePausedText,
  EMAIL_LABEL,
  PASSWORD_LABEL,
  pausedText,
  SIGN_IN_BUTTON,
} from "./password-texts";

const mocks = vi.hoisted(() => ({
  challenge: {
    containerRef: { current: null },
    getToken: vi.fn(),
    retry: vi.fn(),
    state: "idle" as string,
  },
  challengeToken: vi.fn(),
  postAuth: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

vi.mock("./turnstile", () => ({
  challengeToken: mocks.challengeToken,
  useChallenge: () => mocks.challenge,
}));

vi.mock("./password-model", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./password-model")>()),
  postAuth: mocks.postAuth,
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
const { EmailSignInForm } = await import("./email-sign-in-form");

const PAUSE_SECONDS = 900;
const PAUSE_MINUTES = 15;
const PAUSE_MS = PAUSE_SECONDS * 1000;
const CURRENT = "Atual123!";
const NEXT = "Nova12345!";
const EMAIL = "ana@loja.com";
const PASSWORD = "segredo123";

const locked: AuthAnswer = {
  body: { retryAfterSeconds: PAUSE_SECONDS },
  code: "auth_login_locked",
  status: 429,
};

const alertOf = (text: string) =>
  screen.getByText(text).closest('[role="alert"]') as HTMLElement;

const advance = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });

beforeEach(() => {
  vi.useFakeTimers({
    now: new Date("2026-12-17T12:00:00.000Z"),
    toFake: ["Date", "setTimeout", "clearTimeout"],
  });
  mocks.challenge.state = "idle";
  mocks.challengeToken.mockResolvedValue({ token: "tok" });
  mocks.postAuth.mockResolvedValue(locked);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.resetAllMocks();
});

describe("Trocar senha: o fim da pausa por tempo", () => {
  const field = (name: string) =>
    document.querySelector(`input[name="${name}"]`) as HTMLInputElement;
  const submitButton = () =>
    screen.getByRole("button", { name: CHANGE_BUTTON }) as HTMLButtonElement;

  async function pause() {
    render(<ChangePasswordForm />);
    fireEvent.change(field("current-password"), { target: { value: CURRENT } });
    fireEvent.change(field("new-password"), { target: { value: NEXT } });
    await act(async () => {
      fireEvent.click(submitButton());
      await Promise.resolve();
    });
    expect(document.activeElement).toBe(
      alertOf(changePausedText(PAUSE_MINUTES))
    );
  }

  it("com o foco no aviso, o foco vai para Trocar senha, já ligado", async () => {
    await pause();

    advance(PAUSE_MS);

    expect(screen.queryByText(changePausedText(PAUSE_MINUTES))).toBeNull();
    expect(submitButton().getAttribute("aria-disabled")).toBeNull();
    expect(document.activeElement).toBe(submitButton());
  });

  it("com o foco perdido por um clique numa área sem foco, o foco vai para Trocar senha", async () => {
    await pause();
    (document.activeElement as HTMLElement).blur();
    expect(document.activeElement).toBe(document.body);

    advance(PAUSE_MS);

    expect(screen.queryByText(changePausedText(PAUSE_MINUTES))).toBeNull();
    expect(submitButton().getAttribute("aria-disabled")).toBeNull();
    expect(document.activeElement).toBe(submitButton());
  });

  it("com o foco em outro controle, o fim da pausa não o tira de lá", async () => {
    await pause();
    field("new-password").focus();

    advance(PAUSE_MS);

    expect(screen.queryByText(changePausedText(PAUSE_MINUTES))).toBeNull();
    expect(document.activeElement).toBe(field("new-password"));
  });
});

describe("Entrar: o fim da pausa por tempo", () => {
  const emailField = () =>
    screen.getByLabelText(EMAIL_LABEL) as HTMLInputElement;
  const passwordField = () =>
    screen.getByLabelText(PASSWORD_LABEL) as HTMLInputElement;
  const submitButton = () =>
    screen.getByRole("button", { name: SIGN_IN_BUTTON }) as HTMLButtonElement;

  async function pause() {
    render(
      <EmailSignInForm
        disabled={false}
        onSignedIn={vi.fn()}
        onUnverified={vi.fn()}
        siteKey={null}
      />
    );
    fireEvent.change(emailField(), { target: { value: EMAIL } });
    fireEvent.change(passwordField(), { target: { value: PASSWORD } });
    await act(async () => {
      fireEvent.submit(screen.getByRole("form", { name: SIGN_IN_BUTTON }));
      await Promise.resolve();
    });
    expect(document.activeElement).toBe(alertOf(pausedText(PAUSE_MINUTES)));
  }

  it("com o foco no aviso, o foco vai para Entrar, já ligado", async () => {
    await pause();

    advance(PAUSE_MS);

    expect(screen.queryByText(pausedText(PAUSE_MINUTES))).toBeNull();
    expect(submitButton().disabled).toBe(false);
    expect(document.activeElement).toBe(submitButton());
  });

  it("com o Entrar ainda desligado pela verificação, o foco vai para a senha", async () => {
    await pause();
    mocks.challenge.state = "loading";

    advance(PAUSE_MS);

    expect(screen.queryByText(pausedText(PAUSE_MINUTES))).toBeNull();
    expect(submitButton().disabled).toBe(true);
    expect(document.activeElement).toBe(passwordField());
  });

  it("com o foco em outro controle, o fim da pausa não o tira de lá", async () => {
    await pause();
    passwordField().focus();

    advance(PAUSE_MS);

    expect(screen.queryByText(pausedText(PAUSE_MINUTES))).toBeNull();
    expect(document.activeElement).toBe(passwordField());
  });

  it("com outro e-mail e o foco fora de qualquer controle, o fim da pausa não move o foco", async () => {
    await pause();
    fireEvent.change(emailField(), { target: { value: "outra@loja.com" } });
    (document.activeElement as HTMLElement).blur();

    advance(PAUSE_MS);

    expect(document.activeElement).toBe(document.body);
  });

  it("mudar o e-mail tira o aviso e o foco continua no e-mail, também no fim do prazo", async () => {
    await pause();
    emailField().focus();
    fireEvent.change(emailField(), { target: { value: "outra@loja.com" } });
    expect(screen.queryByText(pausedText(PAUSE_MINUTES))).toBeNull();
    expect(document.activeElement).toBe(emailField());

    advance(PAUSE_MS);

    expect(document.activeElement).toBe(emailField());
  });
});

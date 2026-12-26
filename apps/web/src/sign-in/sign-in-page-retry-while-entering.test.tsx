// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { forgetEntryArtVisit } from "./entry-art";
import type { AuthMethodsView } from "./sign-in-model";
import { SignInPage } from "./sign-in-page";
import {
  GOOGLE_RETRY,
  SIGN_IN_CHECKING,
  SIGN_IN_ENTERING,
  SIGN_IN_TITLE,
} from "./sign-in-texts";

const mocks = vi.hoisted(() => ({
  google: {
    failure: null,
    start: vi.fn(),
    startedRef: { current: false },
    starting: false,
  },
  hasSession: vi.fn(),
  loadAuthMethods: vi.fn(),
}));

vi.mock("./sign-in-model", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./sign-in-model")>()),
  hasSession: () => mocks.hasSession(),
  loadAuthMethods: () => mocks.loadAuthMethods(),
}));

vi.mock("./google-start", () => ({
  useGoogleStart: () => mocks.google,
}));

vi.mock("../organization/closed-stores-memory", () => ({
  clearClosedStores: vi.fn(),
}));

vi.mock("./email-sign-in-form", () => ({
  EmailSignInForm: ({ onSignedIn }: { onSignedIn: () => void }) => (
    <button data-testid="password-form" onClick={onSignedIn} type="button">
      senha aceita
    </button>
  ),
}));

const GOOGLE_OFF: AuthMethodsView = {
  emailPassword: true,
  google: false,
  turnstileSiteKey: "k",
};
const SLOW_CHECK_MS = 400;

let replace: ReturnType<typeof vi.fn>;
let onLine = true;

async function settle(ms = 0) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

async function setOnLine(value: boolean) {
  onLine = value;
  act(() => {
    window.dispatchEvent(new Event(value ? "online" : "offline"));
  });
  await settle();
}

const retryButton = () =>
  screen.getByRole<HTMLButtonElement>("button", { name: GOOGLE_RETRY });
const form = () => screen.queryByTestId("password-form");
const title = () =>
  screen.getByRole("heading", { level: 1, name: SIGN_IN_TITLE });

/** Desligado para a pessoa: pelo `disabled` ou pelo `aria-disabled`, que deixa o foco chegar. */
function isOff(button: HTMLButtonElement): boolean {
  return button.disabled || button.getAttribute("aria-disabled") === "true";
}

async function openWithGoogleOff() {
  window.history.replaceState({}, "", "/entrar");
  const { search } = window.location;
  vi.spyOn(window, "location", "get").mockReturnValue({
    replace,
    search,
  } as unknown as Location);
  render(<SignInPage />);
  await settle();
}

async function acceptPassword() {
  fireEvent.click(screen.getByTestId("password-form"));
  await settle();
}

function focusRetry() {
  act(() => {
    retryButton().focus();
  });
  expect(document.activeElement).toBe(retryButton());
}

function lookups() {
  return [
    mocks.hasSession.mock.calls.length,
    mocks.loadAuthMethods.mock.calls.length,
  ];
}

function expectStillEntering() {
  expect(screen.getByText(SIGN_IN_ENTERING)).toBeTruthy();
  expect(screen.queryByText(SIGN_IN_CHECKING)).toBeNull();
  expect(form()).toBeNull();
}

beforeEach(() => {
  vi.useFakeTimers({
    now: new Date("2026-12-26T12:00:00.000Z"),
    toFake: ["Date", "setTimeout", "clearTimeout"],
  });
  const matchMedia = window.matchMedia.bind(window);
  vi.spyOn(window, "matchMedia").mockImplementation((query: string) =>
    query === "(min-width: 1024px)"
      ? ({
          addEventListener: () => undefined,
          matches: false,
          removeEventListener: () => undefined,
        } as unknown as MediaQueryList)
      : matchMedia(query)
  );
  forgetEntryArtVisit();
  onLine = true;
  Object.defineProperty(navigator, "onLine", {
    configurable: true,
    get: () => onLine,
  });
  replace = vi.fn();
  mocks.hasSession.mockReset().mockResolvedValue(false);
  mocks.loadAuthMethods.mockReset().mockResolvedValue(GOOGLE_OFF);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  window.history.replaceState({}, "", "/");
});

describe("SignInPage: Tentar novamente durante Entrando…", () => {
  it("fica desligado, e o toque não muda a tela nem refaz a consulta", async () => {
    await openWithGoogleOff();
    await acceptPassword();
    const before = lookups();

    expect(isOff(retryButton())).toBe(true);
    fireEvent.click(retryButton());
    await settle(SLOW_CHECK_MS);

    expectStillEntering();
    expect(lookups()).toEqual(before);
  });

  it("aponta para o Entrando… como o motivo de estar desligado", async () => {
    await openWithGoogleOff();
    expect(retryButton().getAttribute("aria-describedby")).toBeNull();

    await acceptPassword();

    const id = retryButton().getAttribute("aria-describedby") ?? "";
    expect(document.getElementById(id)?.textContent).toBe(SIGN_IN_ENTERING);
  });

  it("quem está com o foco nele quando a entrada começa fica nele", async () => {
    await openWithGoogleOff();
    focusRetry();

    await acceptPassword();

    expect(retryButton().disabled).toBe(false);
    expect(document.activeElement).toBe(retryButton());
  });

  it("com o foco nele e a conexão caindo durante a entrada, o foco vai ao título", async () => {
    await openWithGoogleOff();
    focusRetry();
    await acceptPassword();

    await setOnLine(false);

    expect(screen.queryByRole("button", { name: GOOGLE_RETRY })).toBeNull();
    expect(document.activeElement).toBe(title());
  });

  it("na volta, segue desligado até a consulta responder, e sem sessão volta a valer", async () => {
    await openWithGoogleOff();
    await acceptPassword();
    await setOnLine(false);
    let answer: (inside: boolean) => void = () => undefined;
    mocks.hasSession.mockReturnValue(
      new Promise<boolean>((resolve) => {
        answer = resolve;
      })
    );
    await setOnLine(true);
    const during = lookups();

    expect(isOff(retryButton())).toBe(true);
    fireEvent.click(retryButton());
    await settle(SLOW_CHECK_MS);
    expectStillEntering();
    expect(lookups()).toEqual(during);

    answer(false);
    await settle();
    expect(isOff(retryButton())).toBe(false);
    expect(screen.queryByText(SIGN_IN_ENTERING)).toBeNull();

    fireEvent.click(retryButton());
    await settle();
    expect(lookups()).toEqual(during.map((count) => count + 1));
  });

  it("na volta com a consulta falhando, volta a valer", async () => {
    await openWithGoogleOff();
    await acceptPassword();
    await setOnLine(false);
    mocks.hasSession.mockRejectedValue(new Error("rede"));

    await setOnLine(true);

    expect(isOff(retryButton())).toBe(false);
    expect(form()).not.toBeNull();
  });
});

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
import { GOOGLE_BUTTON, GOOGLE_RETRY, SIGN_IN_TITLE } from "./sign-in-texts";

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
  EmailSignInForm: () => null,
}));

const GOOGLE_ON: AuthMethodsView = {
  emailPassword: false,
  google: true,
  turnstileSiteKey: null,
};
const GOOGLE_OFF: AuthMethodsView = { ...GOOGLE_ON, google: false };

let onLine = true;

async function settle() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
}

async function loseConnection() {
  onLine = false;
  act(() => {
    window.dispatchEvent(new Event("offline"));
  });
  await settle();
}

async function openWithGoogleOff() {
  mocks.loadAuthMethods.mockResolvedValue(GOOGLE_OFF);
  render(<SignInPage />);
  await settle();
}

const retryButton = () => screen.getByRole("button", { name: GOOGLE_RETRY });

beforeEach(() => {
  vi.useFakeTimers();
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
  window.history.replaceState({}, "", "/entrar");
  mocks.hasSession.mockReset().mockResolvedValue(false);
  mocks.loadAuthMethods.mockReset();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  window.history.replaceState({}, "", "/");
});

describe("SignInPage: o foco de Tentar novamente depois", () => {
  it("devolvido o foco uma vez, a conexão caindo mais tarde não puxa ao título quem já tinha saído", async () => {
    await openWithGoogleOff();
    act(() => {
      retryButton().focus();
    });
    mocks.loadAuthMethods.mockResolvedValue(GOOGLE_ON);
    fireEvent.click(retryButton());
    await settle();
    const google = screen.getByRole("button", { name: GOOGLE_BUTTON });
    expect(document.activeElement).toBe(google);
    act(() => {
      google.blur();
    });

    await loseConnection();

    expect(document.activeElement).toBe(document.body);
  });

  it("trocar de janela não conta como sair do botão: se a conexão cai, o foco vai ao título", async () => {
    await openWithGoogleOff();
    act(() => {
      retryButton().focus();
    });
    // the window loses the focus: the button is blurred and is still the active element
    fireEvent.focusOut(retryButton());

    await loseConnection();

    expect(document.activeElement).toBe(
      screen.getByRole("heading", { level: 1, name: SIGN_IN_TITLE })
    );
  });
});

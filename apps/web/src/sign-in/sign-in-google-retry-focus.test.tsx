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
  GOOGLE_BUTTON,
  GOOGLE_RETRY,
  SIGN_IN_ENTERING,
  SIGN_IN_TITLE,
} from "./sign-in-texts";

const mocks = vi.hoisted(() => ({
  google: {
    failure: null as "indisponivel" | "limite" | null,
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
  EmailSignInForm: () => <div data-testid="password-form" />,
}));

const GOOGLE_ON: AuthMethodsView = {
  emailPassword: true,
  google: true,
  turnstileSiteKey: "k",
};
const GOOGLE_OFF: AuthMethodsView = { ...GOOGLE_ON, google: false };

let replace: ReturnType<typeof vi.fn>;
let onLine = true;

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

async function settle(ms = 0) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

function setOnLine(value: boolean) {
  onLine = value;
  act(() => {
    window.dispatchEvent(new Event(value ? "online" : "offline"));
  });
}

function narrowWindow() {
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
}

function retryButton(): HTMLElement {
  return screen.getByRole("button", { name: GOOGLE_RETRY });
}

function googleButton(): HTMLElement {
  return screen.getByRole("button", { name: GOOGLE_BUTTON });
}

function title(): HTMLElement {
  return screen.getByRole("heading", { level: 1, name: SIGN_IN_TITLE });
}

function otherControl(): HTMLButtonElement {
  const other = document.createElement("button");
  document.body.append(other);
  return other;
}

/**
 * What a browser does to the button that is disabled under the focus: the focus goes to the page. happy-dom does not
 * blur a disabled control, so it is enabled just for the blur and disabled again before the handlers of the page run.
 */
function dropFocus() {
  const control = document.activeElement as HTMLButtonElement;
  control.addEventListener(
    "focusout",
    () => {
      control.disabled = true;
    },
    { once: true }
  );
  act(() => {
    control.disabled = false;
    control.blur();
  });
}

async function openWithGoogleOff() {
  mocks.loadAuthMethods.mockResolvedValue(GOOGLE_OFF);
  window.history.replaceState({}, "", "/entrar");
  const { search } = window.location;
  vi.spyOn(window, "location", "get").mockReturnValue({
    replace,
    search,
  } as unknown as Location);
  render(<SignInPage />);
  await settle();
}

/** Tocar em "Tentar novamente" com o foco nele; a busca fica presa até `resolve`; `methods` é o que as buscas trazem. */
async function tapRetryWithFocus(methods: AuthMethodsView = GOOGLE_OFF) {
  const retry = retryButton();
  act(() => {
    retry.focus();
  });
  expect(document.activeElement).toBe(retry);
  const search = deferred<boolean>();
  mocks.hasSession.mockReturnValue(search.promise);
  mocks.loadAuthMethods.mockResolvedValue(methods);
  fireEvent.click(retry);
  await settle();
  expect((retryButton() as HTMLButtonElement).disabled).toBe(true);
  dropFocus();
  expect(document.activeElement).toBe(document.body);
  return search;
}

async function finishSearch(
  search: ReturnType<typeof deferred<boolean>>,
  inside = false
) {
  search.resolve(inside);
  await settle();
}

beforeEach(() => {
  vi.useFakeTimers();
  narrowWindow();
  onLine = true;
  Object.defineProperty(navigator, "onLine", {
    configurable: true,
    get: () => onLine,
  });
  replace = vi.fn();
  mocks.hasSession.mockReset().mockResolvedValue(false);
  mocks.loadAuthMethods.mockReset();
  mocks.google.failure = null;
  mocks.google.starting = false;
  mocks.google.startedRef.current = false;
  mocks.google.start.mockReset();
});

afterEach(() => {
  cleanup();
  for (const stray of document.body.querySelectorAll(":scope > button")) {
    stray.remove();
  }
  vi.restoreAllMocks();
  vi.useRealTimers();
  window.history.replaceState({}, "", "/");
});

describe("SignInPage: Tentar novamente do Google e o foco", () => {
  it("a busca acaba e o Google segue fora: o foco volta a Tentar novamente", async () => {
    await openWithGoogleOff();
    const search = await tapRetryWithFocus();

    await finishSearch(search);

    expect((retryButton() as HTMLButtonElement).disabled).toBe(false);
    expect(document.activeElement).toBe(retryButton());
  });

  it("a busca falha e o Google segue fora: o foco volta a Tentar novamente", async () => {
    await openWithGoogleOff();
    const retry = retryButton();
    act(() => {
      retry.focus();
    });
    let reject: (reason: unknown) => void = () => undefined;
    mocks.hasSession.mockReturnValue(
      new Promise<boolean>((_, fail) => {
        reject = fail;
      })
    );
    fireEvent.click(retry);
    await settle();
    dropFocus();

    reject(new Error("rede"));
    await settle();

    expect(document.activeElement).toBe(retryButton());
  });

  it("a busca acaba e o Google voltou: o foco vai a Continuar com o Google, já ligado", async () => {
    await openWithGoogleOff();
    const search = await tapRetryWithFocus(GOOGLE_ON);

    await finishSearch(search);

    expect(screen.queryByRole("button", { name: GOOGLE_RETRY })).toBeNull();
    expect((googleButton() as HTMLButtonElement).disabled).toBe(false);
    expect(document.activeElement).toBe(googleButton());
  });

  it("com o foco em Tentar novamente e a conexão caindo, o botão sai e o foco vai ao título", async () => {
    await openWithGoogleOff();
    act(() => {
      retryButton().focus();
    });

    setOnLine(false);
    await settle();

    expect(screen.queryByRole("button", { name: GOOGLE_RETRY })).toBeNull();
    expect(document.activeElement).toBe(title());
  });

  it("a conexão cai durante a busca, com o foco já solto pelo botão desligado: o foco vai ao título", async () => {
    await openWithGoogleOff();
    await tapRetryWithFocus();

    setOnLine(false);
    await settle();

    expect(document.activeElement).toBe(title());
  });

  it("quem foi a outro controle durante a busca fica nele quando o Google segue fora", async () => {
    await openWithGoogleOff();
    const search = await tapRetryWithFocus();
    const other = otherControl();
    act(() => {
      other.focus();
    });

    await finishSearch(search);

    expect((retryButton() as HTMLButtonElement).disabled).toBe(false);
    expect(document.activeElement).toBe(other);
  });

  it("quem foi a outro controle durante a busca fica nele quando o Google voltou", async () => {
    await openWithGoogleOff();
    const search = await tapRetryWithFocus(GOOGLE_ON);
    const other = otherControl();
    act(() => {
      other.focus();
    });

    await finishSearch(search);

    expect((googleButton() as HTMLButtonElement).disabled).toBe(false);
    expect(document.activeElement).toBe(other);
  });

  it("quem deixou Tentar novamente por outro controle não volta ao título quando a conexão cai", async () => {
    await openWithGoogleOff();
    act(() => {
      retryButton().focus();
    });
    const other = otherControl();
    act(() => {
      other.focus();
    });
    act(() => {
      other.blur();
    });
    expect(document.activeElement).toBe(document.body);

    setOnLine(false);
    await settle();

    expect(screen.queryByRole("button", { name: GOOGLE_RETRY })).toBeNull();
    expect(document.activeElement).toBe(document.body);
  });

  it("quem tocou sem ter o foco no botão não ganha foco nenhum quando a busca acaba", async () => {
    await openWithGoogleOff();
    const search = deferred<boolean>();
    mocks.hasSession.mockReturnValue(search.promise);
    const before = document.activeElement;
    fireEvent.click(retryButton());
    await settle();
    expect(document.activeElement).toBe(before);

    await finishSearch(search);

    expect(document.activeElement).toBe(before);
  });

  it("a busca descobre que a pessoa já entrou: Entrando… como antes, sem foco forçado", async () => {
    await openWithGoogleOff();
    const search = await tapRetryWithFocus();

    await finishSearch(search, true);

    expect(screen.getByText(SIGN_IN_ENTERING)).toBeTruthy();
    expect(replace).toHaveBeenCalledWith("/");
    expect(screen.queryByRole("button", { name: GOOGLE_BUTTON })).toBeNull();
    expect(document.activeElement).toBe(document.body);
  });
});

// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { forgetEntryArtVisit } from "./entry-art";
import { EMAIL_LABEL } from "./password-texts";
import type { AuthMethodsView } from "./sign-in-model";
import { SignInPage } from "./sign-in-page";
import {
  GOOGLE_BUTTON,
  GOOGLE_RETRY,
  SIGN_IN_BACK_ONLINE,
  SIGN_IN_CHECKING,
  SIGN_IN_ENTERING,
  SIGN_IN_LIMIT,
} from "./sign-in-texts";

const mocks = vi.hoisted(() => ({
  hasSession: vi.fn(),
  loadAuthMethods: vi.fn(),
}));

vi.mock("./sign-in-model", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./sign-in-model")>()),
  hasSession: () => mocks.hasSession(),
  loadAuthMethods: () => mocks.loadAuthMethods(),
}));

// a start that the server refuses by the rate limit
vi.mock("./google-start", () => ({
  useGoogleStart: () => {
    const [failure, setFailure] = useState<"limite" | null>(null);
    const [startedRef] = useState(() => ({ current: false }));
    return {
      failure,
      start: () => setFailure("limite"),
      startedRef,
      starting: false,
    };
  },
}));

vi.mock("./turnstile", () => ({
  challengeToken: vi.fn(),
  useChallenge: () => ({
    containerRef: { current: null },
    getToken: vi.fn(),
    retry: vi.fn(),
    state: "idle",
  }),
}));

vi.mock("../organization/closed-stores-memory", () => ({
  clearClosedStores: vi.fn(),
}));

const ALL_ON: AuthMethodsView = {
  emailPassword: true,
  google: true,
  turnstileSiteKey: "k",
};

let replace: ReturnType<typeof vi.fn>;
let onLine = true;

async function settle(ms = 0) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

async function mount(search = "") {
  window.history.replaceState({}, "", `/entrar${search}`);
  const current = window.location.search;
  vi.spyOn(window, "location", "get").mockReturnValue({
    replace,
    search: current,
  } as unknown as Location);
  render(<SignInPage />);
  await settle();
}

async function setOnLine(value: boolean) {
  onLine = value;
  act(() => {
    window.dispatchEvent(new Event(value ? "online" : "offline"));
  });
  await settle();
}

function googleButton(): HTMLElement {
  return screen.getByRole("button", { name: GOOGLE_BUTTON });
}

beforeEach(() => {
  vi.useFakeTimers({
    now: new Date("2026-12-17T12:00:00.000Z"),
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
  mocks.loadAuthMethods.mockReset().mockResolvedValue(ALL_ON);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  window.history.replaceState({}, "", "/");
});

describe("SignInPage: o que as buscas e a conexão mostram", () => {
  it("quem nunca perdeu a conexão não lê que ela voltou", async () => {
    await mount();

    expect(screen.queryByText(SIGN_IN_BACK_ONLINE)).toBeNull();
  });

  it("a resposta que chega depois de a conexão cair não leva a pessoa a lugar nenhum", async () => {
    let answer: (inside: boolean) => void = () => undefined;
    mocks.hasSession.mockReturnValue(
      new Promise<boolean>((resolve) => {
        answer = resolve;
      })
    );
    await mount();
    await setOnLine(false);

    answer(true);
    await settle();

    expect(replace).not.toHaveBeenCalled();
    expect(screen.queryByText(SIGN_IN_ENTERING)).toBeNull();
  });

  it("depois de uma busca lenta, Tentar novamente só diz Verificando… se a nova busca também demorar", async () => {
    let answer: (inside: boolean) => void = () => undefined;
    mocks.hasSession.mockReturnValueOnce(
      new Promise<boolean>((resolve) => {
        answer = resolve;
      })
    );
    mocks.loadAuthMethods.mockResolvedValue({ ...ALL_ON, google: false });
    await mount();
    await settle(400);
    expect(screen.getByText(SIGN_IN_CHECKING)).toBeTruthy();
    answer(false);
    await settle();

    mocks.hasSession.mockReturnValue(new Promise(() => undefined));
    fireEvent.click(screen.getByRole("button", { name: GOOGLE_RETRY }));
    await settle();
    expect(screen.queryByText(SIGN_IN_CHECKING)).toBeNull();

    await settle(400);
    expect(screen.getByText(SIGN_IN_CHECKING)).toBeTruthy();
  });

  it("a falha do Google que troca o aviso do endereço leva o foco ao aviso novo", async () => {
    await mount("?erro=google");

    // the tap takes the focus to the button
    act(() => {
      googleButton().focus();
    });
    fireEvent.click(googleButton());
    await settle();

    expect(document.activeElement).toBe(
      screen.getByText(SIGN_IN_LIMIT).closest('[role="alert"]')
    );
  });

  it("o botão do Google deixa de ser o de tinta quando a senha abre", async () => {
    await mount();
    expect(googleButton().classList.contains("bg-primary")).toBe(true);

    fireEvent.change(screen.getByLabelText(EMAIL_LABEL), {
      target: { value: "ana@loja.com" },
    });
    await settle();

    expect(googleButton().classList.contains("bg-primary")).toBe(false);
  });
});

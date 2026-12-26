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
import { EMAIL_LABEL, PASSWORD_LABEL, SIGN_IN_BUTTON } from "./password-texts";
import type { AuthMethodsView } from "./sign-in-model";
import { SignInPage } from "./sign-in-page";
import {
  GOOGLE_BUTTON,
  GOOGLE_RETRY,
  SIGN_IN_CHECKING,
  SIGN_IN_ENTERING,
  SIGN_IN_OFFLINE,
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
  postAuth: vi.fn(),
}));

vi.mock("./sign-in-model", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./sign-in-model")>()),
  hasSession: () => mocks.hasSession(),
  loadAuthMethods: () => mocks.loadAuthMethods(),
}));

vi.mock("./password-model", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./password-model")>()),
  postAuth: mocks.postAuth,
}));

vi.mock("./google-start", () => ({
  useGoogleStart: () => mocks.google,
}));

vi.mock("./turnstile", () => ({
  challengeToken: () => Promise.resolve({ token: "t" }),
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
const GOOGLE_OFF: AuthMethodsView = { ...ALL_ON, google: false };
const SIGNED_IN = { body: {}, code: null, status: 200 };
const SLOW_CHECK_MS = 400;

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

const form = () => screen.queryByRole("form", { name: SIGN_IN_BUTTON });
const googleButton = () =>
  screen.queryByRole<HTMLButtonElement>("button", { name: GOOGLE_BUTTON });
const retryButton = () =>
  screen.getByRole<HTMLButtonElement>("button", { name: GOOGLE_RETRY });

function submitPassword() {
  fireEvent.change(screen.getByLabelText(EMAIL_LABEL), {
    target: { value: "ana@loja.com" },
  });
  fireEvent.change(
    screen.getByLabelText(PASSWORD_LABEL, { selector: "input" }),
    { target: { value: "uma senha comprida" } }
  );
  fireEvent.submit(form() as HTMLElement);
}

async function signInWithPassword(search = "") {
  await mount(search);
  submitPassword();
  await settle();
  expectEntering();
}

const { hasSession: realHasSession } =
  await vi.importActual<typeof import("./sign-in-model")>("./sign-in-model");
/** The real lookup over a network that fails. */
const offlineSessionLookup = () =>
  realHasSession(() => Promise.reject(new TypeError("offline")));

function expectEntering() {
  expect(screen.getByText(SIGN_IN_ENTERING)).toBeTruthy();
  expect(form()).toBeNull();
  expect(googleButton()).toBeNull();
}

function expectEntryScreen() {
  expect(screen.queryByText(SIGN_IN_ENTERING)).toBeNull();
  expect(form()).not.toBeNull();
  expect(googleButton()?.disabled).toBe(false);
}

beforeEach(() => {
  vi.useFakeTimers({
    now: new Date("2026-12-25T12:00:00.000Z"),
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
  mocks.postAuth.mockReset().mockResolvedValue(SIGNED_IN);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  window.history.replaceState({}, "", "/");
});

describe("SignInPage: a conexão cai depois de a senha entrar", () => {
  it("sem rede fica em Entrando…, com o aviso, e nenhuma busca sai", async () => {
    await signInWithPassword();

    await setOnLine(false);

    expectEntering();
    expect(screen.getByText(SIGN_IN_OFFLINE)).toBeTruthy();
    expect(mocks.hasSession).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["sem sessão", () => mocks.hasSession.mockResolvedValue(false)],
    [
      "com a consulta da sessão falhando",
      () => mocks.hasSession.mockImplementation(offlineSessionLookup),
    ],
    [
      "com as duas consultas sem resposta útil",
      () => mocks.loadAuthMethods.mockResolvedValue(null),
    ],
  ])("volta %s: o formulário e o botão voltam", async (_name, arrange) => {
    await signInWithPassword();
    await setOnLine(false);
    arrange();

    await setOnLine(true);

    expectEntryScreen();
    expect(replace).toHaveBeenCalledTimes(1);
  });

  it("volta com sessão: vai ao destino", async () => {
    await signInWithPassword("?voltar=/vendas");
    await setOnLine(false);
    mocks.hasSession.mockResolvedValue(true);

    await setOnLine(true);

    expect(replace).toHaveBeenCalledTimes(2);
    expect(replace).toHaveBeenLastCalledWith("/vendas");
    expectEntering();
  });

  it("quem veio de sessão recusada e entrou com a senha também vai ao destino", async () => {
    await signInWithPassword("?motivo=sessao&voltar=/vendas");
    await setOnLine(false);
    mocks.hasSession.mockResolvedValue(true);

    await setOnLine(true);

    expect(replace).toHaveBeenCalledTimes(2);
    expect(replace).toHaveBeenLastCalledWith("/vendas");
    expectEntering();
  });

  it("uma segunda queda antes de a busca responder deixa a decisão para a busca seguinte", async () => {
    await signInWithPassword();
    await setOnLine(false);
    const stale = deferred<boolean>();
    mocks.hasSession.mockReturnValueOnce(stale.promise);
    await setOnLine(true);
    await setOnLine(false);

    stale.resolve(false);
    await settle();
    expectEntering();

    await setOnLine(true);
    expectEntryScreen();
  });

  it("a senha aceita já sem rede também é decidida pela busca da volta", async () => {
    const answer = deferred<typeof SIGNED_IN>();
    mocks.postAuth.mockReturnValue(answer.promise);
    await mount();
    submitPassword();
    await settle();
    await setOnLine(false);
    answer.resolve(SIGNED_IN);
    await settle();
    expectEntering();

    await setOnLine(true);

    expectEntryScreen();
  });

  it("quem entra de novo depois de voltar não é tirado de Entrando… pela busca da volta", async () => {
    mocks.hasSession.mockReturnValueOnce(Promise.resolve(false));
    await signInWithPassword();
    await setOnLine(false);
    await setOnLine(true);
    const earlier = deferred<boolean>();
    mocks.hasSession.mockReturnValue(earlier.promise);
    await setOnLine(false);
    await setOnLine(true);
    submitPassword();
    await settle();

    earlier.resolve(false);
    await settle();

    expectEntering();
  });

  it("a queda e a volta desenhadas juntas também buscam de novo", async () => {
    await signInWithPassword();

    await act(async () => {
      window.dispatchEvent(new Event("offline"));
      window.dispatchEvent(new Event("online"));
      await vi.advanceTimersByTimeAsync(0);
    });
    await settle();

    expect(mocks.hasSession).toHaveBeenCalledTimes(2);
    expectEntryScreen();
  });
});

describe("SignInPage: resposta atrasada durante a entrada", () => {
  it("a busca do Tentar novamente que responde sem sessão não tira de Entrando…", async () => {
    mocks.loadAuthMethods.mockResolvedValue(GOOGLE_OFF);
    await mount();
    const late = deferred<boolean>();
    mocks.hasSession.mockReturnValue(late.promise);
    fireEvent.click(retryButton());
    await settle();
    submitPassword();
    await settle();
    expectEntering();

    late.resolve(false);
    await settle();

    expectEntering();
  });

  it("a resposta da busca anterior que chega junto com a queda não tira de Entrando…", async () => {
    mocks.loadAuthMethods.mockResolvedValue(GOOGLE_OFF);
    await mount();
    const late = deferred<boolean>();
    mocks.hasSession.mockReturnValue(late.promise);
    fireEvent.click(retryButton());
    await settle();
    submitPassword();
    await settle();

    // the fetch fails in the same turn as the `offline` event, before the screen renders again
    await act(async () => {
      onLine = false;
      window.dispatchEvent(new Event("offline"));
      late.resolve(false);
      await vi.advanceTimersByTimeAsync(0);
    });

    expectEntering();
  });
});

describe("SignInPage: a conexão cai durante um Tentar novamente", () => {
  async function dropWhileRetrying() {
    mocks.loadAuthMethods.mockResolvedValue(GOOGLE_OFF);
    await mount();
    mocks.hasSession.mockReturnValue(new Promise(() => undefined));
    fireEvent.click(retryButton());
    await settle(SLOW_CHECK_MS);
    expect(screen.getByText(SIGN_IN_CHECKING)).toBeTruthy();
    expect(retryButton().disabled).toBe(true);
    await setOnLine(false);
    expect(screen.queryByText(SIGN_IN_CHECKING)).toBeNull();
    expect(screen.getByText(SIGN_IN_OFFLINE)).toBeTruthy();
    expect(googleButton()?.disabled).toBe(true);
  }

  it("some Verificando…, o aviso aparece e, na volta, o Tentar novamente fica ligado", async () => {
    await dropWhileRetrying();

    await setOnLine(true);

    expect(screen.queryByText(SIGN_IN_OFFLINE)).toBeNull();
    expect(retryButton().disabled).toBe(false);
  });

  it("na volta com o Google de novo no servidor, o botão do Google fica ligado", async () => {
    await dropWhileRetrying();
    mocks.hasSession.mockResolvedValue(false);
    mocks.loadAuthMethods.mockResolvedValue(ALL_ON);

    await setOnLine(true);

    expect(googleButton()?.disabled).toBe(false);
  });
});

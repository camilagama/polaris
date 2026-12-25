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
const SLOW_CHECK_MS = 400;
const EMAIL = "ana@loja.com";
const PASSWORD = "uma senha comprida";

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
  screen.getByRole<HTMLButtonElement>("button", { name: GOOGLE_BUTTON });
const emailField = () => screen.getByLabelText<HTMLInputElement>(EMAIL_LABEL);
const passwordField = () =>
  screen.getByLabelText<HTMLInputElement>(PASSWORD_LABEL, {
    selector: "input",
  });

function typeCredentials() {
  fireEvent.change(emailField(), { target: { value: EMAIL } });
  fireEvent.change(passwordField(), { target: { value: PASSWORD } });
}

function expectCredentials() {
  expect(emailField().value).toBe(EMAIL);
  expect(passwordField().value).toBe(PASSWORD);
}

/** Google off, both fields filled and a new lookup held until `answer`. */
async function retryWithTypedForm(methods: AuthMethodsView | null) {
  mocks.loadAuthMethods.mockResolvedValue(GOOGLE_OFF);
  await mount();
  typeCredentials();
  const session = deferred<boolean>();
  mocks.hasSession.mockReturnValue(session.promise);
  mocks.loadAuthMethods.mockResolvedValue(methods);
  fireEvent.click(screen.getByRole("button", { name: GOOGLE_RETRY }));
  await settle();
  return {
    answer: async (inside = false) => {
      session.resolve(inside);
      await settle();
    },
  };
}

/** Whether the form was ever in the page, including between two states the test does not see. */
function watchForm() {
  let seen = false;
  const look = (records: MutationRecord[]) => {
    seen ||= records.some((record) =>
      [...record.addedNodes].some(
        (node) =>
          node instanceof Element &&
          (node.matches("form") || node.querySelector("form") !== null)
      )
    );
  };
  const observer = new MutationObserver(look);
  observer.observe(document.body, { childList: true, subtree: true });
  return () => {
    look(observer.takeRecords());
    observer.disconnect();
    return seen;
  };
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
  mocks.postAuth.mockReset();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  window.history.replaceState({}, "", "/");
});

describe("SignInPage: Tentar novamente não apaga o que foi digitado", () => {
  it("o formulário fica na tela, com o e-mail e a senha, durante e depois da busca", async () => {
    const search = await retryWithTypedForm(GOOGLE_OFF);
    expectCredentials();

    await search.answer();

    expectCredentials();
  });

  it("a resposta que liga o Google de volta também mantém o que foi digitado", async () => {
    const search = await retryWithTypedForm(ALL_ON);

    await search.answer();

    expect(googleButton().disabled).toBe(false);
    expectCredentials();
  });

  it("a busca sem resposta sobre os métodos não desliga a senha que estava na tela", async () => {
    const search = await retryWithTypedForm(null);

    await search.answer();

    expectCredentials();
  });

  it("a resposta que desliga a senha tira o formulário, e o botão do Google volta a ser o de tinta", async () => {
    const search = await retryWithTypedForm({
      ...ALL_ON,
      emailPassword: false,
    });

    await search.answer();

    expect(form()).toBeNull();
    expect(googleButton().classList.contains("bg-primary")).toBe(true);
  });

  it("quem entra com a senha durante a busca segue em Entrando… quando ela responde", async () => {
    mocks.postAuth.mockResolvedValue({ body: {}, code: null, status: 200 });
    const search = await retryWithTypedForm(GOOGLE_OFF);
    const current = form();
    expect(current).not.toBeNull();

    fireEvent.submit(current as HTMLElement);
    await settle();
    expect(screen.getByText(SIGN_IN_ENTERING)).toBeTruthy();

    await search.answer();

    expect(screen.getByText(SIGN_IN_ENTERING)).toBeTruthy();
    expect(form()).toBeNull();
    expect(replace).toHaveBeenCalledTimes(1);
  });
});

describe("SignInPage: a conexão cai durante a busca inicial", () => {
  function expectOfflineScreen() {
    expect(googleButton().disabled).toBe(true);
    expect(screen.getByText(SIGN_IN_OFFLINE)).toBeTruthy();
    expect(screen.queryByText(SIGN_IN_CHECKING)).toBeNull();
    expect(form()).toBeNull();
  }

  it.each([
    ["antes do prazo da busca lenta", SLOW_CHECK_MS - 1],
    ["com Verificando… na tela", SLOW_CHECK_MS],
  ])(
    "%s: fica como quem abre sem conexão, e a volta busca de novo",
    async (_name, elapsed) => {
      mocks.hasSession.mockReturnValueOnce(new Promise(() => undefined));
      await mount();
      await settle(elapsed);

      await setOnLine(false);
      expectOfflineScreen();

      await setOnLine(true);
      expect(mocks.hasSession).toHaveBeenCalledTimes(2);
      expect(mocks.loadAuthMethods).toHaveBeenCalledTimes(2);
      expect(googleButton().disabled).toBe(false);
      expect(form()).not.toBeNull();
    }
  );

  it("quem já está dentro vai ao destino na volta, sem o formulário aparecer", async () => {
    const formSeen = watchForm();
    mocks.hasSession.mockReturnValueOnce(new Promise(() => undefined));
    mocks.hasSession.mockResolvedValue(true);
    await mount("?voltar=/vendas");
    await setOnLine(false);

    await setOnLine(true);

    expect(replace).toHaveBeenCalledWith("/vendas");
    expect(formSeen()).toBe(false);
  });
});

describe("SignInPage: a conexão cai depois de entrar", () => {
  it("Entrando… continua: a queda não devolve a tela de entrada", async () => {
    mocks.postAuth.mockResolvedValue({ body: {}, code: null, status: 200 });
    await mount();
    typeCredentials();
    fireEvent.submit(form() as HTMLElement);
    await settle();

    await setOnLine(false);

    expect(screen.getByText(SIGN_IN_ENTERING)).toBeTruthy();
    expect(form()).toBeNull();
  });
});

describe("SignInPage: a primeira busca de quem já está dentro", () => {
  it("o observador vê um formulário que entra e sai entre duas leituras", () => {
    const formSeen = watchForm();
    const shell = document.createElement("div");
    shell.append(document.createElement("form"));
    document.body.append(shell);
    shell.remove();

    expect(formSeen()).toBe(true);
  });

  it("o formulário não aparece em momento nenhum, nem com a busca lenta", async () => {
    const formSeen = watchForm();
    const session = deferred<boolean>();
    mocks.hasSession.mockReturnValue(session.promise);
    await mount();
    await settle(SLOW_CHECK_MS);

    session.resolve(true);
    await settle();

    expect(replace).toHaveBeenCalledWith("/");
    expect(formSeen()).toBe(false);
  });
});

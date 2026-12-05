// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { useCallback } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { documentTitle } from "../app-shell/navigation-model";
import { forgetEntryArtVisit } from "./entry-art";
import { CONFIRM_PENDING_SIGN_IN } from "./password-texts";
import type { AuthMethodsView } from "./sign-in-model";
import { SignInPage } from "./sign-in-page";
import {
  errorText,
  GOOGLE_BUTTON,
  GOOGLE_BUTTON_PENDING,
  GOOGLE_ERROR_HELP,
  GOOGLE_NOT_OFFERED,
  GOOGLE_RETRY,
  reasonText,
  SIGN_IN_BACK_ONLINE,
  SIGN_IN_CHECKING,
  SIGN_IN_ENTERING,
  SIGN_IN_LIMIT,
  SIGN_IN_OFFLINE,
  SIGN_IN_PAGE_TITLE,
} from "./sign-in-texts";

const mocks = vi.hoisted(() => ({
  clearClosedStores: vi.fn(),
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
  clearClosedStores: (storage: unknown) => mocks.clearClosedStores(storage),
}));

function UnverifiedButton({
  onUnverified,
}: {
  onUnverified: (email: string) => void;
}) {
  const handleClick = useCallback(
    () => onUnverified("ana@loja.com"),
    [onUnverified]
  );
  return (
    <button onClick={handleClick} type="button">
      fake-unverified
    </button>
  );
}

vi.mock("./email-sign-in-form", () => ({
  EmailSignInForm: ({
    disabled,
    onSignedIn,
    onUnverified,
    siteKey,
  }: {
    disabled: boolean;
    onSignedIn: () => void;
    onUnverified: (email: string) => void;
    siteKey: string | null;
  }) => (
    <div
      data-disabled={String(disabled)}
      data-sitekey={siteKey ?? ""}
      data-testid="password-form"
    >
      <button onClick={onSignedIn} type="button">
        fake-signed-in
      </button>
      <UnverifiedButton onUnverified={onUnverified} />
    </div>
  ),
}));

vi.mock("./confirm-email-page", () => ({
  ConfirmEmailPanel: ({
    email,
    intro,
    siteKey,
  }: {
    email: string;
    intro: string;
    siteKey: string | null;
  }) => (
    <div
      data-email={email}
      data-intro={intro}
      data-sitekey={siteKey ?? ""}
      data-testid="confirm-panel"
    />
  ),
}));

const SLOW_CHECK_MS = 400;

const allOn: AuthMethodsView = {
  emailPassword: true,
  google: true,
  turnstileSiteKey: "k",
};

let replace: ReturnType<typeof vi.fn>;
let onLine = true;

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function open(search: string) {
  window.history.replaceState({}, "", `/entrar${search}`);
  const { search: current } = window.location;
  vi.spyOn(window, "location", "get").mockReturnValue({
    replace,
    search: current,
  } as unknown as Location);
}

async function settle(ms = 0) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

async function mount(search = "") {
  open(search);
  render(<SignInPage />);
  await settle();
}

function googleButton() {
  return screen.queryByRole("button", { name: GOOGLE_BUTTON });
}

function isDisabled(element: HTMLElement | null) {
  return (element as HTMLButtonElement | null)?.disabled;
}

function setOnLine(value: boolean) {
  onLine = value;
  act(() => {
    window.dispatchEvent(new Event(value ? "online" : "offline"));
  });
}

/** The window of happy-dom is 1024 px wide; the right half (entry-art.test.tsx) would ask for its picture and keep a timer. */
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

beforeEach(() => {
  vi.useFakeTimers();
  narrowWindow();
  onLine = true;
  Object.defineProperty(navigator, "onLine", {
    configurable: true,
    get: () => onLine,
  });
  replace = vi.fn();
  mocks.clearClosedStores.mockReset();
  mocks.hasSession.mockReset().mockResolvedValue(false);
  mocks.loadAuthMethods.mockReset().mockResolvedValue(allOn);
  mocks.google.failure = null;
  mocks.google.start = vi.fn();
  mocks.google.startedRef = { current: false };
  mocks.google.starting = false;
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("SignInPage: ao abrir", () => {
  it("limpa os nomes das lojas encerradas uma vez e põe o título da página", async () => {
    await mount();
    expect(mocks.clearClosedStores).toHaveBeenCalledTimes(1);
    expect(document.title).toBe(documentTitle(SIGN_IN_PAGE_TITLE));
  });
});

describe("SignInPage: quem já está dentro", () => {
  beforeEach(() => {
    mocks.hasSession.mockResolvedValue(true);
  });

  it("vai direto a / e mostra Entrando…, sem o botão do Google", async () => {
    await mount();
    expect(replace).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledWith("/");
    expect(screen.getByText(SIGN_IN_ENTERING)).toBeTruthy();
    expect(googleButton()).toBeNull();
  });

  it("vai ao endereço de ?voltar=", async () => {
    await mount("?voltar=/vendas");
    expect(replace).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledWith("/vendas");
  });

  it("com motivo=sessao a tela fica: voltar a recusaria de novo e a pessoa estaria aqui outra vez", async () => {
    await mount("?motivo=sessao&voltar=/vendas");
    expect(replace).not.toHaveBeenCalled();
    expect(screen.queryByText(SIGN_IN_ENTERING)).toBeNull();
    expect(isDisabled(googleButton())).toBe(false);
  });

  it("com o toque no Google já em curso a busca não o atropela", async () => {
    mocks.google.startedRef = { current: true };
    await mount();
    expect(replace).not.toHaveBeenCalled();
    expect(screen.queryByText(SIGN_IN_ENTERING)).toBeNull();
  });
});

describe("SignInPage: pronto, com e sem senha", () => {
  it("com a senha ligada mostra o Google ativo e, só depois das buscas, o formulário com a chave do desafio", async () => {
    const pending = deferred<boolean>();
    mocks.hasSession.mockReturnValue(pending.promise);
    open("");
    render(<SignInPage />);
    await settle();
    expect(screen.queryByTestId("password-form")).toBeNull();

    pending.resolve(false);
    await settle();
    expect(isDisabled(googleButton())).toBe(false);
    const form = screen.getByTestId("password-form");
    expect(form.dataset.sitekey).toBe("k");
    expect(form.dataset.disabled).toBe("false");
  });

  it("com emailPassword falso só o Google, sem formulário de e-mail", async () => {
    mocks.loadAuthMethods.mockResolvedValue({ ...allOn, emailPassword: false });
    await mount();
    expect(isDisabled(googleButton())).toBe(false);
    expect(screen.queryByTestId("password-form")).toBeNull();
  });

  it("sem resposta de métodos (null) só o Google, sem formulário de e-mail", async () => {
    mocks.loadAuthMethods.mockResolvedValue(null);
    await mount();
    expect(isDisabled(googleButton())).toBe(false);
    expect(screen.queryByTestId("password-form")).toBeNull();
  });
});

describe("SignInPage: a busca inicial falha", () => {
  function expectReady() {
    expect(screen.queryByText(SIGN_IN_CHECKING)).toBeNull();
    expect(screen.queryByText(SIGN_IN_ENTERING)).toBeNull();
    expect(isDisabled(googleButton())).toBe(false);
    expect(screen.queryByTestId("password-form")).toBeNull();
    expect(replace).not.toHaveBeenCalled();
  }

  it("hasSession rejeita: sai de Verificando…, mostra o Google ativo, sem formulário de e-mail (a chave do desafio não veio), e não vai a lugar nenhum", async () => {
    mocks.hasSession.mockRejectedValue(new Error("rede"));
    await mount();
    expectReady();
  });

  it("hasSession rejeita depois de a busca ficar lenta: o Verificando… sai e o Google segue ativo", async () => {
    let reject: (reason: Error) => void = () => undefined;
    mocks.hasSession.mockReturnValue(
      new Promise<boolean>((_, fail) => {
        reject = fail;
      })
    );
    await mount();
    await settle(SLOW_CHECK_MS);
    expect(screen.getByText(SIGN_IN_CHECKING)).toBeTruthy();

    reject(new Error("rede"));
    await settle();
    expect(screen.queryByText(SIGN_IN_CHECKING)).toBeNull();
    expect(isDisabled(googleButton())).toBe(false);
    expect(replace).not.toHaveBeenCalled();
  });

  it("loadAuthMethods rejeita com hasSession dizendo que não há sessão: mesmo resultado", async () => {
    mocks.hasSession.mockResolvedValue(false);
    mocks.loadAuthMethods.mockRejectedValue(new Error("rede"));
    await mount();
    expectReady();
  });

  it("a rejeição limpa o temporizador do Verificando…: nada pendente depois", async () => {
    mocks.hasSession.mockRejectedValue(new Error("rede"));
    await mount();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("SignInPage: o botão do Google", () => {
  it("um toque chama o início do Google uma vez", async () => {
    await mount();
    fireEvent.click(googleButton() as HTMLElement);
    expect(mocks.google.start).toHaveBeenCalledTimes(1);
  });

  it("com o início em curso o botão diz Abrindo o Google…, fica ocupado e desligado e um novo toque não chama de novo", async () => {
    mocks.google.starting = true;
    await mount();
    expect(googleButton()).toBeNull();
    const pendingButton = screen.getByRole("button", {
      name: GOOGLE_BUTTON_PENDING,
    });
    expect(pendingButton.getAttribute("aria-busy")).toBe("true");
    expect(isDisabled(pendingButton)).toBe(true);

    fireEvent.click(pendingButton);
    expect(mocks.google.start).not.toHaveBeenCalled();
  });

  it("antes do início o botão não está ocupado", async () => {
    await mount();
    expect(googleButton()?.getAttribute("aria-busy")).toBeNull();
  });
});

describe("SignInPage: Google desligado", () => {
  beforeEach(() => {
    mocks.loadAuthMethods.mockResolvedValue({ ...allOn, google: false });
  });

  it("desliga o botão, diz que não está disponível e oferece Tentar novamente, que refaz as buscas e fica desligado enquanto verifica", async () => {
    await mount();
    expect(isDisabled(googleButton())).toBe(true);
    expect(screen.getByText(GOOGLE_NOT_OFFERED)).toBeTruthy();
    const retry = screen.getByRole("button", { name: GOOGLE_RETRY });
    expect(isDisabled(retry)).toBe(false);
    expect(mocks.hasSession).toHaveBeenCalledTimes(1);

    const pending = deferred<boolean>();
    mocks.hasSession.mockReturnValue(pending.promise);
    fireEvent.click(retry);
    await settle();
    expect(mocks.hasSession).toHaveBeenCalledTimes(2);
    expect(isDisabled(screen.getByRole("button", { name: GOOGLE_RETRY }))).toBe(
      true
    );

    pending.resolve(false);
    await settle();
    expect(isDisabled(screen.getByRole("button", { name: GOOGLE_RETRY }))).toBe(
      false
    );
  });

  it("com google null (não respondeu) o Google não é desligado", async () => {
    mocks.loadAuthMethods.mockResolvedValue({
      ...allOn,
      google: null,
    } as unknown as AuthMethodsView);
    await mount();
    expect(isDisabled(googleButton())).toBe(false);
    expect(screen.queryByText(GOOGLE_NOT_OFFERED)).toBeNull();
    expect(screen.queryByRole("button", { name: GOOGLE_RETRY })).toBeNull();
  });
});

describe("SignInPage: busca lenta e rápida", () => {
  it("uma busca lenta só diz Verificando… e mostra o botão ativo aos 400 ms", async () => {
    mocks.hasSession.mockReturnValue(new Promise(() => undefined));
    await mount();
    await settle(SLOW_CHECK_MS - 1);
    expect(screen.queryByText(SIGN_IN_CHECKING)).toBeNull();
    expect(googleButton()).toBeNull();

    await settle(1);
    expect(screen.getByText(SIGN_IN_CHECKING)).toBeTruthy();
    expect(isDisabled(googleButton())).toBe(false);
  });

  it("uma busca rápida (a volta do Google) nunca mostra Verificando… nem o botão antes da hora", async () => {
    const pending = deferred<boolean>();
    mocks.hasSession.mockReturnValue(pending.promise);
    await mount();
    await settle(SLOW_CHECK_MS - 100);
    expect(googleButton()).toBeNull();
    pending.resolve(true);
    await settle(SLOW_CHECK_MS * 2);
    expect(screen.queryByText(SIGN_IN_CHECKING)).toBeNull();
    expect(googleButton()).toBeNull();
    expect(screen.getByText(SIGN_IN_ENTERING)).toBeTruthy();
  });

  it("a resposta limpa o temporizador do Verificando…: nada pendente depois de pronta", async () => {
    await mount();
    expect(isDisabled(googleButton())).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("SignInPage: sem conexão", () => {
  it("offline nada vai à rede, o botão fica desligado com o aviso; ao voltar busca e diz que voltou; ao cair desliga e tira o voltou", async () => {
    onLine = false;
    await mount();
    expect(mocks.hasSession).not.toHaveBeenCalled();
    expect(mocks.loadAuthMethods).not.toHaveBeenCalled();
    expect(isDisabled(googleButton())).toBe(true);
    expect(screen.getByText(SIGN_IN_OFFLINE)).toBeTruthy();

    setOnLine(true);
    await settle();
    expect(mocks.hasSession).toHaveBeenCalledTimes(1);
    expect(mocks.loadAuthMethods).toHaveBeenCalledTimes(1);
    expect(screen.getByText(SIGN_IN_BACK_ONLINE)).toBeTruthy();
    expect(screen.queryByText(SIGN_IN_OFFLINE)).toBeNull();
    expect(isDisabled(googleButton())).toBe(false);

    setOnLine(false);
    await settle();
    expect(isDisabled(googleButton())).toBe(true);
    expect(screen.getByText(SIGN_IN_OFFLINE)).toBeTruthy();
    expect(screen.queryByText(SIGN_IN_BACK_ONLINE)).toBeNull();
    expect(screen.getByTestId("password-form").dataset.disabled).toBe("true");
  });
});

describe("SignInPage: erros do endereço e do Google", () => {
  it("?erro=google mostra a frase e a ajuda do Google", async () => {
    await mount("?erro=google");
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain(errorText("google"));
    expect(alert.textContent).toContain(GOOGLE_ERROR_HELP);
  });

  it("uma falha do início do Google mostra o seu texto, sem a ajuda do Google", async () => {
    mocks.google.failure = "limite";
    await mount("?erro=google");
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain(SIGN_IN_LIMIT);
    expect(alert.textContent).not.toContain(errorText("google"));
    expect(alert.textContent).not.toContain(GOOGLE_ERROR_HELP);
  });

  it("?motivo= põe a frase do motivo", async () => {
    await mount("?motivo=saiu");
    const text = reasonText("saiu");
    expect(text).not.toBeNull();
    expect(screen.getByText(text ?? "")).toBeTruthy();
  });
});

describe("SignInPage: do formulário de e-mail", () => {
  it("entrou: mostra Entrando… e vai a voltar (ou /)", async () => {
    await mount("?voltar=/vendas");
    fireEvent.click(screen.getByRole("button", { name: "fake-signed-in" }));
    await settle();
    expect(replace).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledWith("/vendas");
    expect(screen.getByText(SIGN_IN_ENTERING)).toBeTruthy();
  });

  it("entrou sem ?voltar=: vai a /", async () => {
    await mount();
    fireEvent.click(screen.getByRole("button", { name: "fake-signed-in" }));
    await settle();
    expect(replace).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledWith("/");
  });

  it("e-mail não confirmado: troca a tela pelo painel Confirme seu e-mail, com o e-mail e a chave das buscas", async () => {
    await mount();
    fireEvent.click(screen.getByRole("button", { name: "fake-unverified" }));
    await settle();
    const panel = screen.getByTestId("confirm-panel");
    expect(panel.dataset.email).toBe("ana@loja.com");
    expect(panel.dataset.sitekey).toBe("k");
    expect(panel.dataset.intro).toBe(CONFIRM_PENDING_SIGN_IN);
    expect(googleButton()).toBeNull();
  });
});

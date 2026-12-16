// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TabPanelScope } from "../app-shell/screen-title";
import type { AuthAnswer } from "./password-model";
import type { AuthMethodsView } from "./sign-in-model";

const mocks = vi.hoisted(() => ({
  loadAuthMethods: vi.fn(),
  postAuth: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

vi.mock("./password-model", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./password-model")>()),
  postAuth: mocks.postAuth,
}));

vi.mock("./sign-in-model", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./sign-in-model")>()),
  loadAuthMethods: mocks.loadAuthMethods,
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

vi.mock("../app-shell/not-found-page", () => ({ NotFoundPage: () => null }));
vi.mock("../app-shell/session-ended-notice", () => ({
  SessionEndedNotice: () => null,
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
vi.mock("../offline/logout-dialog", () => ({ LogoutDialog: () => null }));

const { ChangePasswordPage } = await import("./change-password-page");
const { VerifyLink } = await import("./confirm-email-page");
const { UnlockPage } = await import("./unlock-page");

const READY: AuthMethodsView = {
  emailPassword: true,
  google: true,
  turnstileSiteKey: "k",
};
const TRY_AGAIN_NAME = "Tentar novamente";
const PASSWORD_TITLE = /senha/iu;

const answer = (status: number, code: string | null = null): AuthAnswer => ({
  body: null,
  code,
  status,
});

interface Held<T> {
  reject: (reason: unknown) => void;
  resolve: (value: T) => void;
}

function hold<T>(mock: ReturnType<typeof vi.fn>): Held<T> {
  let held: Held<T> = { reject: () => undefined, resolve: () => undefined };
  mock.mockImplementationOnce(
    () =>
      new Promise<T>((resolve, reject) => {
        held = { reject, resolve };
      })
  );
  return {
    reject: (reason) => held.reject(reason),
    resolve: (value) => held.resolve(value),
  };
}

async function settle() {
  await act(async () => {
    await new Promise<void>((done) => {
      setTimeout(done, 0);
    });
  });
}

function retryButton(): HTMLElement {
  return screen.getByRole("button", { name: TRY_AGAIN_NAME });
}

function title(): HTMLElement {
  return screen.getByRole("heading", { level: 1 });
}

function focusRetry(): HTMLElement {
  const button = retryButton();
  act(() => {
    button.focus();
  });
  expect(document.activeElement).toBe(button);
  return button;
}

beforeEach(() => {
  mocks.postAuth.mockReset();
  mocks.loadAuthMethods.mockReset();
  mocks.loadAuthMethods.mockResolvedValue(READY);
});

afterEach(() => {
  cleanup();
  window.history.replaceState({}, "", "/");
});

describe("Trocar senha: Tentar novamente não perde o foco", () => {
  async function openUnavailable() {
    mocks.loadAuthMethods.mockResolvedValueOnce(null);
    render(<ChangePasswordPage />);
    await settle();
    return focusRetry();
  }

  it("o toque leva o foco ao título durante a leitura e ele fica lá quando o formulário chega", async () => {
    await openUnavailable();
    const read = hold<AuthMethodsView | null>(mocks.loadAuthMethods);

    fireEvent.click(retryButton());
    await settle();

    expect(screen.queryByRole("button", { name: TRY_AGAIN_NAME })).toBeNull();
    expect(document.activeElement).toBe(title());

    act(() => {
      read.resolve(READY);
    });
    await settle();

    expect(
      document.querySelector('input[name="current-password"]')
    ).toBeTruthy();
    expect(document.activeElement).toBe(title());
    expect(mocks.loadAuthMethods).toHaveBeenCalledTimes(2);
  });

  it("uma nova falha deixa o foco dentro da página, no aviso, e não no corpo", async () => {
    await openUnavailable();
    const read = hold<AuthMethodsView | null>(mocks.loadAuthMethods);

    fireEvent.click(retryButton());
    await settle();
    expect(document.activeElement).toBe(title());

    act(() => {
      read.resolve(null);
    });
    await settle();

    expect(screen.getByRole("alert")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("alert"));
    expect(document.activeElement).not.toBe(document.body);
  });

  it("quem já foi a outro controle fica nele", async () => {
    await openUnavailable();
    const other = document.createElement("button");
    document.body.append(other);
    const read = hold<AuthMethodsView | null>(mocks.loadAuthMethods);
    act(() => {
      other.focus();
    });
    fireEvent.click(retryButton());
    await settle();
    expect(document.activeElement).toBe(other);

    act(() => {
      read.resolve(READY);
    });
    await settle();

    expect(document.activeElement).toBe(other);
    other.remove();
  });

  it("sem toque no botão, a página sozinha só leva o foco ao título ao abrir, como antes", async () => {
    const other = document.createElement("button");
    document.body.append(other);
    other.focus();
    mocks.loadAuthMethods.mockResolvedValueOnce(READY);
    render(<ChangePasswordPage />);
    await settle();

    expect(
      document.querySelector('input[name="current-password"]')
    ).toBeTruthy();
    expect(document.activeElement).toBe(title());
    other.remove();
  });

  it("como aba de Minha conta, abrir não tira o foco da aba", async () => {
    const tab = document.createElement("button");
    document.body.append(tab);
    tab.focus();
    mocks.loadAuthMethods.mockResolvedValueOnce(READY);
    render(
      <TabPanelScope>
        <ChangePasswordPage />
      </TabPanelScope>
    );
    await settle();

    expect(
      document.querySelector('input[name="current-password"]')
    ).toBeTruthy();
    expect(document.activeElement).toBe(tab);
    tab.remove();
  });

  it("como aba, o toque em Tentar novamente também leva o foco ao título", async () => {
    mocks.loadAuthMethods.mockResolvedValueOnce(null);
    render(
      <TabPanelScope>
        <ChangePasswordPage />
      </TabPanelScope>
    );
    await settle();
    focusRetry();
    const read = hold<AuthMethodsView | null>(mocks.loadAuthMethods);

    fireEvent.click(retryButton());
    await settle();

    expect(document.activeElement).toBe(
      screen.getByRole("heading", { level: 2, name: PASSWORD_TITLE })
    );
    act(() => {
      read.resolve(READY);
    });
    await settle();
    expect(document.activeElement).toBe(
      screen.getByRole("heading", { level: 2, name: PASSWORD_TITLE })
    );
  });
});

describe("link de desbloqueio: Tentar novamente não perde o foco", () => {
  async function openUnavailable() {
    window.history.replaceState({}, "", "/desbloquear#token=tok-link");
    mocks.postAuth.mockResolvedValueOnce(answer(503));
    render(<UnlockPage />);
    await screen.findByRole("button", { name: TRY_AGAIN_NAME });
    // the alert that came with the button takes the focus in its own effect: let it run before the test takes the button
    await settle();
    return focusRetry();
  }

  it("o toque leva o foco ao título durante a leitura, e o título continua o mesmo quando o link é aceito", async () => {
    await openUnavailable();
    const read = hold<AuthAnswer>(mocks.postAuth);

    fireEvent.click(retryButton());
    await settle();

    const heading = title();
    expect(document.activeElement).toBe(heading);
    expect(mocks.postAuth).toHaveBeenCalledTimes(2);

    act(() => {
      read.resolve(answer(200));
    });
    await settle();

    expect(screen.getByRole("link", { name: "Entrar" })).toBeTruthy();
    expect(title()).toBe(heading);
    expect(heading.isConnected).toBe(true);
    expect(document.activeElement).not.toBe(document.body);
    expect(mocks.postAuth).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["vencido", answer(400, "verification_link_expired")],
    ["inválido", answer(400)],
  ])(
    "com o link %s o título continua o mesmo elemento e o foco fica na página",
    async (_name, reply) => {
      await openUnavailable();
      const read = hold<AuthAnswer>(mocks.postAuth);
      fireEvent.click(retryButton());
      await settle();
      const heading = title();
      expect(document.activeElement).toBe(heading);

      act(() => {
        read.resolve(reply);
      });
      await settle();

      expect(title()).toBe(heading);
      expect(heading.isConnected).toBe(true);
      expect(heading.tabIndex).toBe(-1);
      expect(document.activeElement).not.toBe(document.body);
      expect(document.activeElement?.closest("main")).toBeTruthy();
    }
  );

  it("uma nova falha deixa o foco no aviso, dentro da página", async () => {
    await openUnavailable();
    const read = hold<AuthAnswer>(mocks.postAuth);
    fireEvent.click(retryButton());
    await settle();
    expect(document.activeElement).toBe(title());

    act(() => {
      read.resolve(answer(503));
    });
    await settle();

    expect(document.activeElement).toBe(screen.getByRole("alert"));
  });

  it("quem já foi a outro controle fica nele", async () => {
    await openUnavailable();
    const other = document.createElement("button");
    document.body.append(other);
    const read = hold<AuthAnswer>(mocks.postAuth);
    act(() => {
      other.focus();
    });
    fireEvent.click(retryButton());
    await settle();
    expect(document.activeElement).toBe(other);

    act(() => {
      read.resolve(answer(200));
    });
    await settle();

    expect(document.activeElement).not.toBe(title());
    other.remove();
  });

  it("sem toque no botão, a primeira leitura não leva o foco ao título", async () => {
    window.history.replaceState({}, "", "/desbloquear#token=tok-link");
    const read = hold<AuthAnswer>(mocks.postAuth);
    render(<UnlockPage />);
    await settle();
    expect(document.activeElement).not.toBe(title());
    act(() => {
      read.resolve(answer(503));
    });
    await settle();
    expect(document.activeElement).not.toBe(title());
  });
});

describe("link de confirmação do e-mail: Tentar novamente não perde o foco", () => {
  async function openUnavailable() {
    mocks.postAuth.mockResolvedValueOnce(answer(503));
    render(<VerifyLink siteKey="k" token="tok" />);
    await screen.findByRole("button", { name: TRY_AGAIN_NAME });
    // the alert that came with the button takes the focus in its own effect: let it run before the test takes the button
    await settle();
    return focusRetry();
  }

  it("o toque leva o foco ao título durante a leitura, e o título continua o mesmo quando o e-mail é confirmado", async () => {
    await openUnavailable();
    const read = hold<AuthAnswer>(mocks.postAuth);

    fireEvent.click(retryButton());
    await settle();

    const heading = title();
    expect(document.activeElement).toBe(heading);
    expect(mocks.postAuth).toHaveBeenCalledTimes(2);

    act(() => {
      read.resolve(answer(200));
    });
    await settle();

    expect(screen.getByRole("link", { name: "Entrar" })).toBeTruthy();
    expect(title()).toBe(heading);
    expect(heading.isConnected).toBe(true);
    expect(document.activeElement).not.toBe(document.body);
    expect(mocks.postAuth).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["vencido", answer(400, "verification_link_expired")],
    ["inválido", answer(400)],
  ])(
    "com o link %s o título continua o mesmo elemento e o foco fica na página",
    async (_name, reply) => {
      await openUnavailable();
      const read = hold<AuthAnswer>(mocks.postAuth);
      fireEvent.click(retryButton());
      await settle();
      const heading = title();
      expect(document.activeElement).toBe(heading);

      act(() => {
        read.resolve(reply);
      });
      await settle();

      expect(title()).toBe(heading);
      expect(heading.isConnected).toBe(true);
      expect(document.activeElement).not.toBe(document.body);
      expect(document.activeElement?.closest("main")).toBeTruthy();
    }
  );

  it("uma nova falha deixa o foco no aviso, dentro da página", async () => {
    await openUnavailable();
    const read = hold<AuthAnswer>(mocks.postAuth);
    fireEvent.click(retryButton());
    await settle();
    expect(document.activeElement).toBe(title());

    act(() => {
      read.resolve(answer(503));
    });
    await settle();

    expect(document.activeElement).toBe(screen.getByRole("alert"));
  });

  it("quem já foi a outro controle fica nele", async () => {
    await openUnavailable();
    const other = document.createElement("button");
    document.body.append(other);
    const read = hold<AuthAnswer>(mocks.postAuth);
    act(() => {
      other.focus();
    });
    fireEvent.click(retryButton());
    await settle();
    expect(document.activeElement).toBe(other);

    act(() => {
      read.resolve(answer(200));
    });
    await settle();

    expect(document.activeElement).not.toBe(title());
    other.remove();
  });

  it("sem toque no botão, a primeira leitura não leva o foco ao título", async () => {
    const read = hold<AuthAnswer>(mocks.postAuth);
    render(<VerifyLink siteKey="k" token="tok" />);
    await settle();
    expect(document.activeElement).not.toBe(title());
    act(() => {
      read.resolve(answer(503));
    });
    await settle();
    expect(document.activeElement).not.toBe(title());
  });
});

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

const { VerifyLink } = await import("./confirm-email-page");
const { UnlockPage } = await import("./unlock-page");

const READY: AuthMethodsView = {
  emailPassword: true,
  google: true,
  turnstileSiteKey: "k",
};
const TRY_AGAIN_NAME = "Tentar novamente";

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

describe.each([
  [
    "link de desbloqueio",
    () => {
      window.history.replaceState({}, "", "/desbloquear#token=tok-link");
      render(<UnlockPage />);
    },
  ],
  [
    "link de confirmação do e-mail",
    () => {
      render(<VerifyLink siteKey="k" token="tok" />);
    },
  ],
])(
  "%s com o limite de tentativas: Tentar novamente não perde o foco",
  (_name, open) => {
    async function openLimited() {
      mocks.postAuth.mockResolvedValueOnce(answer(429));
      open();
      await screen.findByRole("button", { name: TRY_AGAIN_NAME });
      // the alert that came with the button takes the focus in its own effect: let it run before the test takes the button
      await settle();
      return focusRetry();
    }

    it("o toque leva o foco ao título durante a leitura e o mantém lá até a resposta", async () => {
      await openLimited();
      const read = hold<AuthAnswer>(mocks.postAuth);

      fireEvent.click(retryButton());
      await settle();

      const heading = title();
      expect(screen.queryByRole("button", { name: TRY_AGAIN_NAME })).toBeNull();
      expect(document.activeElement).toBe(heading);
      expect(mocks.postAuth).toHaveBeenCalledTimes(2);
      await settle();
      expect(document.activeElement).toBe(heading);

      act(() => {
        read.resolve(answer(200));
      });
      await settle();
    });

    it("quando o link é aceito o título é o mesmo elemento e o foco passa à mensagem, não ao corpo", async () => {
      await openLimited();
      const read = hold<AuthAnswer>(mocks.postAuth);
      fireEvent.click(retryButton());
      await settle();
      const heading = title();
      expect(document.activeElement).toBe(heading);

      act(() => {
        read.resolve(answer(200));
      });
      await settle();

      expect(screen.getByRole("link", { name: "Entrar" })).toBeTruthy();
      expect(title()).toBe(heading);
      expect(heading.isConnected).toBe(true);
      expect(document.activeElement).not.toBe(document.body);
      expect(document.activeElement?.closest("main")).toBeTruthy();
      expect(mocks.postAuth).toHaveBeenCalledTimes(2);
    });

    it("um novo limite deixa o foco no aviso, dentro da página", async () => {
      await openLimited();
      const read = hold<AuthAnswer>(mocks.postAuth);
      fireEvent.click(retryButton());
      await settle();
      expect(document.activeElement).toBe(title());

      act(() => {
        read.resolve(answer(429));
      });
      await settle();

      expect(document.activeElement).toBe(screen.getByRole("alert"));
    });
  }
);

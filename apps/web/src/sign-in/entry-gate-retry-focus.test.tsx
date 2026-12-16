// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { type ReactElement, type RefObject, useEffect, useRef } from "react";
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

const { ConfirmEmailPage } = await import("./confirm-email-page");
const { EntryAlert, EntryGate, EntryScreen } = await import("./entry-ui");
const { ForgotPasswordPage } = await import("./forgot-password-page");
const { ResetPasswordPage } = await import("./reset-password-page");
const { SignUpPage } = await import("./sign-up-page");
const { UnlockPage } = await import("./unlock-page");

const READY: AuthMethodsView = {
  emailPassword: true,
  google: true,
  turnstileSiteKey: "k",
};
const TRY_AGAIN_NAME = "Tentar novamente";

const answer = (status: number): AuthAnswer => ({
  body: null,
  code: null,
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

function otherControl(): HTMLButtonElement {
  const other = document.createElement("button");
  document.body.append(other);
  return other;
}

beforeEach(() => {
  mocks.postAuth.mockReset();
  mocks.postAuth.mockResolvedValue(answer(200));
  mocks.loadAuthMethods.mockReset();
  mocks.loadAuthMethods.mockResolvedValue(READY);
});

afterEach(() => {
  cleanup();
  for (const stray of document.body.querySelectorAll(":scope > button")) {
    stray.remove();
  }
  window.history.replaceState({}, "", "/");
});

interface Screen {
  address: string;
  /** "status": the screen that comes in puts the focus on its own notice, as it does on any open. */
  arrival: "status" | "title";
  name: string;
  page: () => ReactElement;
}

const SCREENS: Screen[] = [
  {
    address: "/criar-conta",
    arrival: "title",
    name: "Criar conta",
    page: () => <SignUpPage />,
  },
  {
    address: "/esqueci-a-senha",
    arrival: "title",
    name: "Esqueci a senha",
    page: () => <ForgotPasswordPage />,
  },
  {
    address: "/redefinir-senha#token=tok-reset",
    arrival: "title",
    name: "Nova senha",
    page: () => <ResetPasswordPage />,
  },
  {
    address: "/redefinir-senha",
    arrival: "status",
    name: "Nova senha, sem o link",
    page: () => <ResetPasswordPage />,
  },
  {
    address: "/confirmar-email#token=tok-confirm",
    arrival: "status",
    name: "Confirmar e-mail",
    page: () => <ConfirmEmailPage />,
  },
  {
    address: "/confirmar-email",
    arrival: "title",
    name: "Confirmar e-mail, sem o link",
    page: () => <ConfirmEmailPage />,
  },
  {
    address: "/desbloquear#token=tok-unlock",
    arrival: "status",
    name: "Desbloquear",
    page: () => <UnlockPage />,
  },
  {
    address: "/desbloquear",
    arrival: "status",
    name: "Desbloquear, sem o link",
    page: () => <UnlockPage />,
  },
];

describe.each(SCREENS)(
  "$name: Tentar novamente da abertura não perde o foco",
  ({ address, arrival, page }) => {
    async function openUnavailable() {
      window.history.replaceState({}, "", address);
      mocks.loadAuthMethods.mockResolvedValueOnce(null);
      render(page());
      await settle();
      return focusRetry();
    }

    function arrived(): HTMLElement {
      return arrival === "title" ? title() : screen.getByRole("status");
    }

    it("o toque leva o foco ao título enquanto lê e, com a resposta, ao título da tela que entrou ou ao aviso que ela focou", async () => {
      await openUnavailable();
      const read = hold<AuthMethodsView | null>(mocks.loadAuthMethods);

      fireEvent.click(retryButton());
      await settle();

      expect(screen.queryByRole("button", { name: TRY_AGAIN_NAME })).toBeNull();
      expect(document.activeElement).toBe(title());
      expect(mocks.loadAuthMethods).toHaveBeenCalledTimes(2);

      act(() => {
        read.resolve(READY);
      });
      await settle();

      expect(mocks.loadAuthMethods).toHaveBeenCalledTimes(2);
      expect(title().isConnected).toBe(true);
      expect(document.activeElement).toBe(arrived());
    });

    it("uma nova falha deixa o foco dentro da página e não no corpo", async () => {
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
    });

    it("quem largou o título sem ir a outro controle fica onde está", async () => {
      await openUnavailable();
      const read = hold<AuthMethodsView | null>(mocks.loadAuthMethods);
      fireEvent.click(retryButton());
      await settle();
      expect(document.activeElement).toBe(title());
      act(() => {
        title().blur();
      });
      await settle();
      expect(document.activeElement).toBe(document.body);

      act(() => {
        read.resolve(READY);
      });
      await settle();

      expect(document.activeElement).toBe(
        arrival === "title" ? document.body : arrived()
      );
    });

    it("quem já foi a outro controle fica nele", async () => {
      await openUnavailable();
      const other = otherControl();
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

      expect(document.activeElement).toBe(
        arrival === "title" ? other : arrived()
      );
    });

    it("sem toque no botão, a abertura normal não move o foco", async () => {
      window.history.replaceState({}, "", address);
      const other = otherControl();
      other.focus();
      const read = hold<AuthMethodsView | null>(mocks.loadAuthMethods);
      render(page());
      await settle();
      expect(document.activeElement).toBe(other);

      act(() => {
        read.resolve(READY);
      });
      await settle();

      expect(title().isConnected).toBe(true);
      expect(document.activeElement).toBe(
        arrival === "title" ? other : arrived()
      );
      expect(mocks.loadAuthMethods).toHaveBeenCalledTimes(1);
    });
  }
);

describe("o portão e a tela que entrou", () => {
  function FocusesField({
    titleRef,
  }: {
    titleRef: RefObject<HTMLHeadingElement | null>;
  }) {
    const field = useRef<HTMLInputElement>(null);
    useEffect(() => {
      field.current?.focus();
    }, []);
    return (
      <EntryScreen title="Tela" titleRef={titleRef}>
        <input aria-label="Campo" ref={field} />
      </EntryScreen>
    );
  }

  async function openUnavailable(ui: ReactElement) {
    mocks.loadAuthMethods.mockResolvedValueOnce(null);
    render(ui);
    await settle();
    focusRetry();
    const read = hold<AuthMethodsView | null>(mocks.loadAuthMethods);
    fireEvent.click(retryButton());
    await settle();
    expect(document.activeElement).toBe(title());
    return read;
  }

  it("o campo que a tela focou ao entrar fica com o foco", async () => {
    const read = await openUnavailable(
      <EntryGate title="Portão">
        {(methods) => <FocusesField titleRef={methods.titleRef} />}
      </EntryGate>
    );

    act(() => {
      read.resolve(READY);
    });
    await settle();

    expect(document.activeElement).toBe(screen.getByLabelText("Campo"));
  });

  it("o aviso que a tela focou ao entrar fica com o foco", async () => {
    const read = await openUnavailable(
      <EntryGate title="Portão">
        {(methods) => (
          <EntryScreen title="Tela" titleRef={methods.titleRef}>
            <EntryAlert>Algo a ler</EntryAlert>
          </EntryScreen>
        )}
      </EntryGate>
    );

    act(() => {
      read.resolve(READY);
    });
    await settle();

    expect(document.activeElement).toBe(screen.getByRole("alert"));
  });

  it("a tela que não passa a titleRef não recebe o foco, que fica no corpo como antes", async () => {
    const read = await openUnavailable(
      <EntryGate title="Portão">
        {() => (
          <div>
            <EntryScreen title="Tela">
              <p>Texto</p>
            </EntryScreen>
          </div>
        )}
      </EntryGate>
    );

    act(() => {
      read.resolve(READY);
    });
    await settle();

    expect(document.activeElement).toBe(document.body);
  });
});

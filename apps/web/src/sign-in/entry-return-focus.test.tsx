// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as PasswordModel from "./password-model";
import {
  FORGOT_BUTTON,
  NEW_PASSWORD_LABEL,
  PASSWORD_LABEL,
  RESET_BUTTON,
  SIGN_UP_BUTTON,
} from "./password-texts";

const mocks = vi.hoisted(() => ({ postAuth: vi.fn() }));

vi.mock("./password-model", async (importOriginal) => ({
  ...(await importOriginal<typeof PasswordModel>()),
  postAuth: mocks.postAuth,
}));
vi.mock("./entry-methods", () => ({
  useEntryMethods: () => ({
    methods: { google: true, siteKey: "k", state: "ready" },
    retry: vi.fn(),
  }),
}));
vi.mock("./google-start", () => ({
  useGoogleStart: () => ({
    failure: null,
    start: vi.fn(),
    startedRef: { current: false },
    starting: false,
  }),
}));

const EMAIL = "ana@loja.com";
const PASSWORD = "Segredo123!";

type User = ReturnType<typeof userEvent.setup>;

let online = true;
const execute = vi.fn();
const scripts: HTMLScriptElement[] = [];
// imported anew in each test: the challenge loader is one per module and remembers the script it got
let ForgotPasswordPage: () => ReactNode;
let SignUpPage: () => ReactNode;
let ResetPasswordForm: (props: {
  siteKey: string | null;
  token: string;
}) => ReactNode;

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

async function setOnline(value: boolean) {
  online = value;
  act(() => {
    window.dispatchEvent(new Event(value ? "online" : "offline"));
  });
  await flush();
}

async function answerScript(result: "error" | "load") {
  const script = scripts.at(-1);
  if (!script) {
    throw new Error("no challenge script was asked for");
  }
  if (result === "load") {
    window.turnstile = {
      execute,
      remove: vi.fn(),
      render: () => "w1",
      reset: vi.fn(),
    };
  }
  act(() => {
    script.dispatchEvent(new Event(result));
  });
  await flush();
}

beforeEach(async () => {
  vi.resetModules();
  ({ ForgotPasswordPage } = await import("./forgot-password-page"));
  ({ SignUpPage } = await import("./sign-up-page"));
  ({ ResetPasswordForm } = await import("./reset-password-page"));
  online = true;
  scripts.length = 0;
  vi.spyOn(navigator, "onLine", "get").mockImplementation(() => online);
  vi.spyOn(document.head, "append").mockImplementation((...nodes) => {
    for (const node of nodes) {
      const script = node as HTMLScriptElement;
      script.remove = () => undefined;
      scripts.push(script);
    }
  });
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("no network")));
  mocks.postAuth.mockResolvedValue({ body: null, code: null, status: 200 });
});

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(window, "turnstile");
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

interface Screen {
  fill: (user: User) => Promise<void>;
  page: () => ReactNode;
  path: string;
  submit: string;
}

const SCREENS: Screen[] = [
  {
    fill: async (user) => {
      await user.type(screen.getByLabelText("E-mail"), EMAIL);
      await user.type(screen.getByLabelText(PASSWORD_LABEL), PASSWORD);
      await user.click(screen.getByRole("checkbox"));
    },
    page: () => <SignUpPage />,
    path: "/criar-conta",
    submit: SIGN_UP_BUTTON,
  },
  {
    fill: async (user) => {
      await user.type(screen.getByLabelText("E-mail"), EMAIL);
    },
    page: () => <ForgotPasswordPage />,
    path: "/esqueci-a-senha",
    submit: FORGOT_BUTTON,
  },
  {
    fill: async (user) => {
      await user.type(screen.getByLabelText(NEW_PASSWORD_LABEL), PASSWORD);
    },
    page: () => <ResetPasswordForm siteKey="k" token="link" />,
    path: "/redefinir-senha",
    submit: RESET_BUTTON,
  },
];

describe.each(SCREENS)(
  "$path: a conexão volta com a confirmação ainda por carregar",
  ({ fill, page, submit }) => {
    const button = () =>
      screen.getByRole<HTMLButtonElement>("button", { name: submit });

    /** The focus is on the button while there is no connection; the return leaves the script on its way. */
    async function backWithScriptPending(before: "error" | "pending") {
      const user = userEvent.setup();
      render(page());
      await flush();
      await fill(user);
      await setOnline(false);
      if (before === "error") {
        await answerScript("error");
      }
      button().focus();
      await setOnline(true);
      return user;
    }

    it.each(["error", "pending"] as const)(
      "o botão segue focável e desligado (script %s na queda) e nada sai, nem por Enter",
      async (before) => {
        const user = await backWithScriptPending(before);

        expect(button().disabled).toBe(false);
        expect(button().getAttribute("aria-disabled")).toBe("true");
        expect(document.activeElement).toBe(button());

        await user.keyboard("{Enter}");
        await user.keyboard(" ");
        await user.click(button());
        const form = button().closest("form");
        if (!form) {
          throw new Error("no form around the button");
        }
        fireEvent.submit(form);
        await flush();

        expect(execute).not.toHaveBeenCalled();
        expect(mocks.postAuth).not.toHaveBeenCalled();
        // the refusal says nothing: no alert blames the blocker while the script is still coming
        expect(screen.queryByRole("alert")).toBeNull();
      }
    );

    it("o script chega: o botão liga com o foco onde estava e nada é enviado sozinho", async () => {
      await backWithScriptPending("error");

      await answerScript("load");

      expect(button().getAttribute("aria-disabled")).toBeNull();
      expect(button().disabled).toBe(false);
      expect(document.activeElement).toBe(button());
      expect(execute).not.toHaveBeenCalled();
      expect(mocks.postAuth).not.toHaveBeenCalled();
    });

    it("na primeira carga, sem queda, o botão continua disabled", async () => {
      const user = userEvent.setup();
      render(page());
      await flush();
      await fill(user);

      expect(button().disabled).toBe(true);
    });
  }
);

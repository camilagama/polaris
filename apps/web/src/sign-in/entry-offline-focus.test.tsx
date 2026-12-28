// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as PasswordModel from "./password-model";
import {
  CHALLENGE_BLOCKED,
  CHALLENGE_BLOCKED_LINK,
  EMAIL_LABEL,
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
  useGoogleStart: () => ({ failure: null, start: vi.fn(), starting: false }),
}));

interface WidgetOptions {
  callback: (token: string) => void;
  "unsupported-callback": () => void;
}

const PASSWORD = "Segredo123!";

let online = true;
let widget: WidgetOptions;
const scripts: HTMLScriptElement[] = [];

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

async function dropConnection() {
  online = false;
  act(() => {
    window.dispatchEvent(new Event("offline"));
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
      execute: vi.fn(),
      remove: vi.fn(),
      render: (_container, options) => {
        widget = options;
        return "w1";
      },
      reset: vi.fn(),
    };
  }
  act(() => {
    script.dispatchEvent(new Event(result));
  });
  await flush();
}

const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

interface Screen {
  blocked: string;
  button: string;
  field: string;
  fill: () => void;
  name: string;
  page: () => Promise<ReactNode>;
}

// the pages are imported anew in each test: the challenge loader is one per module and remembers the script it got
const SCREENS: Screen[] = [
  {
    blocked: CHALLENGE_BLOCKED,
    button: SIGN_UP_BUTTON,
    field: EMAIL_LABEL,
    fill: () => {
      type(EMAIL_LABEL, "ana@loja.com");
      type(PASSWORD_LABEL, PASSWORD);
      fireEvent.click(screen.getByRole("checkbox"));
    },
    name: "/criar-conta",
    page: async () =>
      createElement((await import("./sign-up-page")).SignUpPage),
  },
  {
    blocked: CHALLENGE_BLOCKED,
    button: FORGOT_BUTTON,
    field: EMAIL_LABEL,
    fill: () => type(EMAIL_LABEL, "ana@loja.com"),
    name: "/esqueci-a-senha",
    page: async () =>
      createElement(
        (await import("./forgot-password-page")).ForgotPasswordPage
      ),
  },
  {
    blocked: CHALLENGE_BLOCKED_LINK,
    button: RESET_BUTTON,
    field: NEW_PASSWORD_LABEL,
    fill: () => type(NEW_PASSWORD_LABEL, PASSWORD),
    name: "/redefinir-senha",
    page: async () =>
      createElement((await import("./reset-password-page")).ResetPasswordForm, {
        siteKey: "k",
        token: "link",
      }),
  },
];

beforeEach(() => {
  vi.resetModules();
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
  // the drawing of the right half asks for its pictures: not what these tests look at
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("no network")));
});

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(window, "turnstile");
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe.each(SCREENS)("$name: o foco quando a conexão cai", (found) => {
  const button = () => screen.getByRole("button", { name: found.button });
  const field = () => screen.getByLabelText(found.field);

  async function open(script: "error" | "load") {
    render(await found.page());
    await flush();
    await answerScript(script);
    found.fill();
  }

  /** The alert a submit gives when the browser cannot run the confirmation: it takes the focus by itself. */
  async function refusedSubmit() {
    await open("load");
    fireEvent.click(button());
    await flush();
    act(() => widget["unsupported-callback"]());
    await flush();
  }

  it("o alerta do script bloqueado com o foco sai e o foco vai para o botão de envio", async () => {
    await open("error");
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toBe(found.blocked);
    act(() => alert.focus());
    expect(document.activeElement).toBe(alert);

    await dropConnection();

    expect(screen.queryByText(found.blocked)).toBeNull();
    expect(document.activeElement).toBe(button());
    expect(button().getAttribute("aria-disabled")).toBe("true");
    expect((button() as HTMLButtonElement).disabled).toBe(false);
  });

  it("o alerta do envio recusado com o foco sai e o foco vai para o botão de envio", async () => {
    await refusedSubmit();
    expect(document.activeElement).toBe(screen.getByRole("alert"));
    expect(document.activeElement?.textContent).toBe(found.blocked);

    await dropConnection();

    expect(screen.queryByText(found.blocked)).toBeNull();
    expect(document.activeElement).toBe(button());
  });

  it("o foco num campo fica no campo", async () => {
    await open("error");
    act(() => field().focus());

    await dropConnection();

    expect(screen.queryByText(found.blocked)).toBeNull();
    expect(document.activeElement).toBe(field());
  });

  it("o foco que já estava na página não vai para o botão", async () => {
    await open("error");
    act(() => (document.activeElement as HTMLElement | null)?.blur());

    await dropConnection();

    expect(screen.queryByText(found.blocked)).toBeNull();
    expect(document.activeElement).toBe(document.body);
  });

  it("um alerta que continua na tela fica com o foco", async () => {
    mocks.postAuth.mockResolvedValue({ body: null, code: null, status: 500 });
    await open("load");
    fireEvent.click(button());
    await flush();
    act(() => widget.callback("tok"));
    await flush();
    const alert = screen.getByRole("alert");
    expect(alert.textContent).not.toBe(found.blocked);
    expect(document.activeElement).toBe(alert);

    await dropConnection();

    expect(document.activeElement).toBe(alert);
  });
});

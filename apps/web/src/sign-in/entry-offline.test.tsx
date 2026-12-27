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
  CHALLENGE_BLOCKED,
  CHALLENGE_FAILED,
  FORGOT_BUTTON,
  PASSWORD_LABEL,
  SIGN_UP_BUTTON,
  TRY_AGAIN,
  UNAVAILABLE,
} from "./password-texts";
import { GOOGLE_BUTTON } from "./sign-in-texts";

const mocks = vi.hoisted(() => ({
  googleStart: vi.fn(),
  postAuth: vi.fn(),
}));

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
    start: mocks.googleStart,
    startedRef: { current: false },
    starting: false,
  }),
}));

const EMAIL = "ana@loja.com";
const PASSWORD = "Segredo123!";
const SIGN_UP_OFFLINE = "Sem conexão. Conecte-se para criar a conta.";
const FORGOT_OFFLINE = "Sem conexão. Conecte-se para receber o link.";

type User = ReturnType<typeof userEvent.setup>;

interface WidgetOptions {
  callback: (token: string) => void;
  "error-callback": () => boolean;
  "unsupported-callback": () => void;
}

let online = true;
let widget: WidgetOptions;
const renderWidget = vi.fn();
const execute = vi.fn();
const scripts: HTMLScriptElement[] = [];
// imported anew in each test: the challenge loader is one per module and remembers the script it got
let ForgotPasswordPage: () => ReactNode;
let SignUpPage: () => ReactNode;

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

/** The script asked for last arrives (`load`) or does not (`error`). */
async function answerScript(result: "error" | "load") {
  const script = scripts.at(-1);
  if (!script) {
    throw new Error("no challenge script was asked for");
  }
  if (result === "load") {
    window.turnstile = {
      execute,
      remove: vi.fn(),
      render: (container, options) => {
        renderWidget(container, options);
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

/** The widget answers the submit under way. */
async function giveToken() {
  act(() => widget.callback("tok"));
  await flush();
}

beforeEach(async () => {
  vi.resetModules();
  ({ ForgotPasswordPage } = await import("./forgot-password-page"));
  ({ SignUpPage } = await import("./sign-up-page"));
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
  mocks.postAuth.mockResolvedValue({ body: null, code: null, status: 200 });
});

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(window, "turnstile");
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

const emailField = () => screen.getByLabelText<HTMLInputElement>("E-mail");
const passwordField = () =>
  screen.getByLabelText<HTMLInputElement>(PASSWORD_LABEL);
const button = (name: string) =>
  screen.getByRole<HTMLButtonElement>("button", { name });
const submitForm = () => {
  const form = emailField().closest("form");
  if (!form) {
    throw new Error("no form around the e-mail");
  }
  fireEvent.submit(form);
};

function descriptionOf(element: HTMLElement): string {
  return (element.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .map((id) => document.getElementById(id)?.textContent ?? "")
    .join(" ");
}

function expectOff(name: string, reason: string) {
  const element = button(name);
  expect(element.getAttribute("aria-disabled")).toBe("true");
  expect(element.disabled).toBe(false);
  expect(descriptionOf(element)).toContain(reason);
}

function expectOn(name: string) {
  const element = button(name);
  expect(element.getAttribute("aria-disabled")).toBeNull();
  expect(element.disabled).toBe(false);
}

interface Screen {
  /** Every button of the screen that goes to the network. */
  buttons: string[];
  fill: (user: User) => Promise<void>;
  offline: string;
  page: () => ReactNode;
  path: string;
  submit: string;
}

const SCREENS: Screen[] = [
  {
    buttons: [SIGN_UP_BUTTON, GOOGLE_BUTTON],
    fill: async (user) => {
      await user.type(emailField(), EMAIL);
      await user.type(passwordField(), PASSWORD);
      await user.click(screen.getByRole("checkbox"));
    },
    offline: SIGN_UP_OFFLINE,
    page: () => <SignUpPage />,
    path: "/criar-conta",
    submit: SIGN_UP_BUTTON,
  },
  {
    buttons: [FORGOT_BUTTON],
    fill: async (user) => {
      await user.type(emailField(), EMAIL);
    },
    offline: FORGOT_OFFLINE,
    page: () => <ForgotPasswordPage />,
    path: "/esqueci-a-senha",
    submit: FORGOT_BUTTON,
  },
];

describe.each(SCREENS)(
  "$path sem conexão",
  ({ buttons, fill, offline, page, submit }) => {
    /** The screen with the script of the confirmation arrived, failed or still on its way. */
    async function open(script: "error" | "load" | "pending") {
      const user = userEvent.setup();
      render(page());
      await flush();
      if (script !== "pending") {
        await answerScript(script);
      }
      return user;
    }

    it("com conexão não há aviso e os botões estão ligados", async () => {
      const user = await open("load");
      await fill(user);

      expect(screen.queryByText(offline)).toBeNull();
      for (const name of buttons) {
        expectOn(name);
      }
    });

    it("diz o texto da tela e desliga os botões com o aviso como motivo", async () => {
      const user = await open("load");
      await fill(user);

      await setOnline(false);

      expect(screen.getByText(offline).closest("[role=status]")).not.toBeNull();
      for (const name of buttons) {
        expectOff(name, offline);
      }
    });

    it("nem toque, nem Enter, nem o envio do formulário fazem pedido", async () => {
      const user = await open("load");
      await fill(user);
      await setOnline(false);

      await buttons.reduce(async (previous, name) => {
        await previous;
        await user.click(button(name));
        button(name).focus();
        await user.keyboard("{Enter}");
        await user.keyboard(" ");
      }, Promise.resolve());
      await user.type(emailField(), "{Enter}");
      submitForm();
      await flush();

      expect(execute).not.toHaveBeenCalled();
      expect(mocks.postAuth).not.toHaveBeenCalled();
      expect(mocks.googleStart).not.toHaveBeenCalled();
      expect(emailField().value).toBe(EMAIL);
    });

    it("na volta o aviso sai, os botões ligam, o digitado fica e nada é enviado sozinho", async () => {
      const user = await open("load");
      await fill(user);
      await setOnline(false);
      submitForm();

      await setOnline(true);

      expect(screen.queryByText(offline)).toBeNull();
      for (const name of buttons) {
        expectOn(name);
      }
      expect(emailField().value).toBe(EMAIL);
      expect(execute).not.toHaveBeenCalled();
      expect(mocks.postAuth).not.toHaveBeenCalled();
      // the confirmation had come: it is not asked for again
      expect(scripts).toHaveLength(1);
      expect(renderWidget).toHaveBeenCalledTimes(1);
    });

    it("a confirmação que não carregou sem conexão não culpa o bloqueador e é pedida de novo na volta", async () => {
      const user = await open("pending");
      await fill(user);
      await setOnline(false);
      await answerScript("error");

      expect(screen.queryByText(CHALLENGE_BLOCKED)).toBeNull();
      expect(screen.queryByRole("button", { name: TRY_AGAIN })).toBeNull();
      expectOff(submit, offline);
      expect(scripts).toHaveLength(1);

      await setOnline(true);

      expect(scripts).toHaveLength(2);
      expect(screen.queryByText(CHALLENGE_BLOCKED)).toBeNull();
      await answerScript("load");
      expect(renderWidget).toHaveBeenCalledTimes(1);
      expectOn(submit);
      expect(emailField().value).toBe(EMAIL);
      expect(mocks.postAuth).not.toHaveBeenCalled();
    });

    it("o script que atravessa a queda e só falha depois da volta é pedido de novo", async () => {
      await open("pending");
      await setOnline(false);
      await setOnline(true);
      expect(scripts).toHaveLength(1);

      await answerScript("error");

      expect(scripts).toHaveLength(2);
      expect(screen.queryByText(CHALLENGE_BLOCKED)).toBeNull();
    });

    it("bloqueado de verdade: o aviso some sem conexão, há um só pedido na volta e, falhando, ele reaparece", async () => {
      const user = await open("error");
      await fill(user);
      expect(screen.getByText(CHALLENGE_BLOCKED)).toBeTruthy();

      await setOnline(false);
      expect(screen.queryByText(CHALLENGE_BLOCKED)).toBeNull();

      await setOnline(true);
      expect(scripts).toHaveLength(2);
      await answerScript("error");

      expect(scripts).toHaveLength(2);
      expect(screen.getByText(CHALLENGE_BLOCKED)).toBeTruthy();
      expect(button(submit).getAttribute("aria-disabled")).toBe("true");
      submitForm();
      await flush();
      expect(mocks.postAuth).not.toHaveBeenCalled();
    });

    it("uma segunda queda no meio do novo pedido não gasta a volta seguinte", async () => {
      await open("error");
      await setOnline(false);
      await setOnline(true);
      await setOnline(false);
      await answerScript("error");
      expect(screen.queryByText(CHALLENGE_BLOCKED)).toBeNull();

      await setOnline(true);

      expect(scripts).toHaveLength(3);
    });

    it("a queda durante a confirmação não envia nem mostra erro; a pessoa envia depois", async () => {
      const user = await open("load");
      await fill(user);
      await user.click(button(submit));
      expect(execute).toHaveBeenCalledTimes(1);

      await setOnline(false);
      await giveToken();

      expect(mocks.postAuth).not.toHaveBeenCalled();
      expect(screen.queryByText(CHALLENGE_FAILED)).toBeNull();
      expect(screen.queryByText(UNAVAILABLE)).toBeNull();
      expectOff(submit, offline);
      expect(emailField().value).toBe(EMAIL);

      await setOnline(true);
      expectOn(submit);
      expect(mocks.postAuth).not.toHaveBeenCalled();
    });

    it("o aviso do bloqueador dado por um envio também não fica sem conexão", async () => {
      const user = await open("load");
      await fill(user);
      await user.click(button(submit));
      act(() => widget["unsupported-callback"]());
      await flush();
      expect(screen.getByText(CHALLENGE_BLOCKED)).toBeTruthy();

      await setOnline(false);

      expect(screen.queryByText(CHALLENGE_BLOCKED)).toBeNull();
      expect(screen.getByText(offline)).toBeTruthy();

      await setOnline(true);

      // it does not come back to ask for a reload, nor to take the focus from where the person is
      expect(screen.queryByText(CHALLENGE_BLOCKED)).toBeNull();
    });

    it("a confirmação que falha sem conexão não mostra erro", async () => {
      const user = await open("load");
      await fill(user);
      await user.click(button(submit));

      await setOnline(false);
      act(() => {
        widget["error-callback"]();
      });
      await flush();

      expect(screen.queryByText(CHALLENGE_FAILED)).toBeNull();
      expectOff(submit, offline);
      expect(mocks.postAuth).not.toHaveBeenCalled();
    });

    it("queda e volta antes da resposta da confirmação: nada sai sozinho, e a pessoa envia de novo", async () => {
      const user = await open("load");
      await fill(user);
      await user.click(button(submit));

      await setOnline(false);
      await setOnline(true);
      await giveToken();

      expect(mocks.postAuth).not.toHaveBeenCalled();
      expectOn(submit);

      await user.click(button(submit));
      await giveToken();
      expect(mocks.postAuth).toHaveBeenCalledTimes(1);
    });

    it("o foco em 'Tentar novamente' vai ao título quando a queda o tira da tela", async () => {
      await open("error");
      button(TRY_AGAIN).focus();

      await setOnline(false);

      expect(document.activeElement).toBe(
        screen.getByRole("heading", { level: 1 })
      );
    });

    it("o pedido que saiu com conexão e falhou mantém a mensagem de hoje", async () => {
      mocks.postAuth.mockResolvedValue({ body: null, code: null, status: 0 });
      const user = await open("load");
      await fill(user);

      await user.click(button(submit));
      await giveToken();

      expect(mocks.postAuth).toHaveBeenCalledTimes(1);
      expect(screen.getByText(UNAVAILABLE)).toBeTruthy();
      await setOnline(false);
      expect(screen.getByText(UNAVAILABLE)).toBeTruthy();
    });
  }
);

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
  BACK_TO_SIGN_IN,
  CHALLENGE_BLOCKED_LINK,
  CHALLENGE_FAILED,
  NEW_PASSWORD_LABEL,
  RESET_BUTTON,
  RESET_DONE,
  RESET_UNCONFIRMED,
  TRY_AGAIN,
  UNAVAILABLE,
} from "./password-texts";

const mocks = vi.hoisted(() => ({ postAuth: vi.fn() }));

vi.mock("./password-model", async (importOriginal) => ({
  ...(await importOriginal<typeof PasswordModel>()),
  postAuth: mocks.postAuth,
}));

const PASSWORD = "Segredo123!";
const OFFLINE = "Sem conexão. Conecte-se para trocar a senha.";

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

async function giveToken() {
  act(() => widget.callback("tok"));
  await flush();
}

beforeEach(async () => {
  vi.resetModules();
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

const field = () => screen.getByLabelText<HTMLInputElement>(NEW_PASSWORD_LABEL);
const button = () =>
  screen.getByRole<HTMLButtonElement>("button", { name: RESET_BUTTON });
const submitForm = () => {
  const form = field().closest("form");
  if (!form) {
    throw new Error("no form around the password");
  }
  fireEvent.submit(form);
};
const descriptionOf = (element: HTMLElement) =>
  (element.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .map((id) => document.getElementById(id)?.textContent ?? "")
    .join(" ");

/** The screen with the script of the confirmation arrived, failed or still on its way, and the password typed. */
async function open(script: "error" | "load" | "pending") {
  const user = userEvent.setup();
  render(<ResetPasswordForm siteKey="k" token="link" />);
  await flush();
  if (script !== "pending") {
    await answerScript(script);
  }
  await user.type(field(), PASSWORD);
  return user;
}

function expectOffForTheConnection() {
  expect(button().getAttribute("aria-disabled")).toBe("true");
  expect(button().disabled).toBe(false);
  expect(descriptionOf(button())).toContain(OFFLINE);
}

function expectOn() {
  expect(button().getAttribute("aria-disabled")).toBeNull();
  expect(button().disabled).toBe(false);
}

describe("/redefinir-senha sem conexão", () => {
  it("com conexão não há aviso e o botão está ligado", async () => {
    await open("load");

    expect(screen.queryByText(OFFLINE)).toBeNull();
    expectOn();
  });

  it("diz o texto e desliga o botão com o aviso como motivo", async () => {
    await open("load");

    await setOnline(false);

    expect(screen.getByText(OFFLINE).closest("[role=status]")).not.toBeNull();
    expectOffForTheConnection();
  });

  it("nem toque, nem Enter, nem o envio do formulário pedem confirmação ou enviam", async () => {
    const user = await open("load");
    await setOnline(false);

    await user.click(button());
    button().focus();
    await user.keyboard("{Enter}");
    await user.keyboard(" ");
    await user.type(field(), "{Enter}");
    submitForm();
    await flush();

    expect(execute).not.toHaveBeenCalled();
    expect(mocks.postAuth).not.toHaveBeenCalled();
    expect(field().value).toBe(PASSWORD);
  });

  it("na volta o aviso sai, o botão liga sem recarregar, a senha fica e nada é enviado sozinho", async () => {
    await open("load");
    await setOnline(false);
    submitForm();

    await setOnline(true);

    expect(screen.queryByText(OFFLINE)).toBeNull();
    expectOn();
    expect(field().value).toBe(PASSWORD);
    expect(execute).not.toHaveBeenCalled();
    expect(mocks.postAuth).not.toHaveBeenCalled();
    expect(scripts).toHaveLength(1);
    expect(renderWidget).toHaveBeenCalledTimes(1);
  });

  it("a confirmação que não carregou sem conexão não culpa o bloqueador e é pedida de novo na volta", async () => {
    const user = await open("pending");
    await setOnline(false);
    await answerScript("error");

    expect(screen.queryByText(CHALLENGE_BLOCKED_LINK)).toBeNull();
    expectOffForTheConnection();
    expect(scripts).toHaveLength(1);

    await setOnline(true);

    expect(scripts).toHaveLength(2);
    expect(screen.queryByText(CHALLENGE_BLOCKED_LINK)).toBeNull();
    await answerScript("load");
    expectOn();
    expect(field().value).toBe(PASSWORD);
    expect(mocks.postAuth).not.toHaveBeenCalled();

    await user.click(button());
    await giveToken();
    expect(mocks.postAuth).toHaveBeenCalledTimes(1);
    expect(screen.getByText(RESET_DONE)).toBeTruthy();
  });

  it("bloqueado de verdade: o aviso some sem conexão e volta se o novo pedido falhar, ainda sem 'Tentar novamente'", async () => {
    await open("error");
    expect(screen.getByText(CHALLENGE_BLOCKED_LINK)).toBeTruthy();

    await setOnline(false);
    expect(screen.queryByText(CHALLENGE_BLOCKED_LINK)).toBeNull();

    await setOnline(true);
    expect(scripts).toHaveLength(2);
    await answerScript("error");

    expect(scripts).toHaveLength(2);
    expect(screen.getByText(CHALLENGE_BLOCKED_LINK)).toBeTruthy();
    expect(screen.queryByRole("button", { name: TRY_AGAIN })).toBeNull();
    expect(button().getAttribute("aria-disabled")).toBe("true");
  });

  it("o aviso do bloqueador dado por um envio também sai sem conexão e não volta", async () => {
    const user = await open("load");
    await user.click(button());
    act(() => widget["unsupported-callback"]());
    await flush();
    expect(screen.getByText(CHALLENGE_BLOCKED_LINK)).toBeTruthy();

    await setOnline(false);

    expect(screen.queryByText(CHALLENGE_BLOCKED_LINK)).toBeNull();
    expect(screen.getByText(OFFLINE)).toBeTruthy();

    await setOnline(true);

    expect(screen.queryByText(CHALLENGE_BLOCKED_LINK)).toBeNull();
  });

  it("a queda durante a confirmação não envia, mesmo que a conexão volte antes da resposta", async () => {
    const user = await open("load");
    await user.click(button());

    await setOnline(false);
    await setOnline(true);
    await giveToken();

    expect(mocks.postAuth).not.toHaveBeenCalled();
    expect(screen.queryByText(CHALLENGE_FAILED)).toBeNull();
    expect(screen.queryByText(UNAVAILABLE)).toBeNull();
    expectOn();
    expect(field().value).toBe(PASSWORD);

    await user.click(button());
    await giveToken();
    expect(mocks.postAuth).toHaveBeenCalledTimes(1);
  });

  it("a confirmação que falha sem conexão não mostra erro", async () => {
    const user = await open("load");
    await user.click(button());

    await setOnline(false);
    act(() => {
      widget["error-callback"]();
    });
    await flush();

    expect(screen.queryByText(CHALLENGE_FAILED)).toBeNull();
    expectOffForTheConnection();
    expect(mocks.postAuth).not.toHaveBeenCalled();
  });

  it("a queda com o pedido já a caminho não troca o texto da dúvida", async () => {
    let answer: (value: unknown) => void = () => undefined;
    mocks.postAuth.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      })
    );
    const user = await open("load");
    await user.click(button());
    await giveToken();
    expect(mocks.postAuth).toHaveBeenCalledTimes(1);

    await setOnline(false);
    await act(async () => {
      answer({ body: null, code: null, status: 0 });
      await Promise.resolve();
    });

    expect(screen.getByText(RESET_UNCONFIRMED)).toBeTruthy();
    expect(field().value).toBe(PASSWORD);
  });

  it("a queda na tentativa seguinte não apaga o aviso de que a senha pode já estar valendo", async () => {
    mocks.postAuth.mockResolvedValue({ body: null, code: null, status: 0 });
    const user = await open("load");
    await user.click(button());
    await giveToken();
    expect(screen.getByText(RESET_UNCONFIRMED)).toBeTruthy();

    await user.click(button());
    await setOnline(false);
    await giveToken();

    expect(mocks.postAuth).toHaveBeenCalledTimes(1);
    expect(screen.getByText(RESET_UNCONFIRMED)).toBeTruthy();
    expect(screen.getByRole("link", { name: BACK_TO_SIGN_IN })).toBeTruthy();
  });

  it("o pedido que saiu e ficou sem resposta continua dizendo que a senha pode já estar valendo", async () => {
    mocks.postAuth.mockResolvedValue({ body: null, code: null, status: 0 });
    const user = await open("load");

    await user.click(button());
    await giveToken();

    expect(mocks.postAuth).toHaveBeenCalledTimes(1);
    expect(screen.getByText(RESET_UNCONFIRMED)).toBeTruthy();
    await setOnline(false);
    expect(screen.getByText(RESET_UNCONFIRMED)).toBeTruthy();
  });
});

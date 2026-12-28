// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type * as PasswordModel from "./password-model";
import {
  CHALLENGE_BLOCKED,
  EMAIL_LABEL,
  FORGOT_BUTTON,
  TRY_AGAIN,
  TRYING_AGAIN,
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

const OFFLINE = "Sem conexão. Conecte-se para receber o link.";

interface WidgetOptions {
  callback: (token: string) => void;
}

let online = true;
let widget: WidgetOptions;
const execute = vi.fn();
const scripts: HTMLScriptElement[] = [];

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

// imported anew in each test: the challenge loader is one per module and remembers the script it got
async function openPage() {
  const { ForgotPasswordPage } = await import("./forgot-password-page");
  render(<ForgotPasswordPage />);
  await flush();
}

const emailField = () => screen.getByLabelText<HTMLInputElement>(EMAIL_LABEL);
const submit = () =>
  screen.getByRole<HTMLButtonElement>("button", { name: FORGOT_BUTTON });
const fillEmail = () =>
  fireEvent.change(emailField(), { target: { value: "ana@loja.com" } });

// the first transform of the page counts against the time limit of whichever case the shuffle puts first
beforeAll(async () => {
  await import("./forgot-password-page");
}, 60_000);

beforeEach(() => {
  vi.resetModules();
  window.history.replaceState(null, "", "/esqueci-a-senha");
  window.sessionStorage.clear();
  window.localStorage.clear();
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

describe("a tela aberta já sem conexão", () => {
  beforeEach(() => {
    online = false;
  });

  it("diz que não há conexão, desliga o envio e não pede confirmação", async () => {
    await openPage();
    // the script can come with no connection, from the browser's cache
    await answerScript("load");
    fillEmail();

    expect(screen.getByText(OFFLINE).closest("[role=status]")).not.toBeNull();
    expect(submit().getAttribute("aria-disabled")).toBe("true");

    fireEvent.click(submit());
    await flush();

    expect(execute).not.toHaveBeenCalled();
    expect(mocks.postAuth).not.toHaveBeenCalled();
  });

  it("o script que não veio é pedido de novo na volta, sem culpar o bloqueador", async () => {
    await openPage();
    await answerScript("error");
    expect(screen.queryByText(CHALLENGE_BLOCKED)).toBeNull();

    await setOnline(true);

    expect(scripts).toHaveLength(2);
    expect(screen.queryByText(CHALLENGE_BLOCKED)).toBeNull();
  });

  it("na volta com o script a caminho, o botão segue focável e não perde o foco", async () => {
    await openPage();
    act(() => submit().focus());

    await setOnline(true);

    expect(submit().disabled).toBe(false);
    expect(submit().getAttribute("aria-disabled")).toBe("true");
    expect(document.activeElement).toBe(submit());
  });
});

describe("a queda com a tela aberta", () => {
  it("quem foi para o campo enquanto o aviso saía continua no campo", async () => {
    await openPage();
    await answerScript("error");
    const alert = screen.getByRole("alert");
    act(() => alert.focus());
    expect(document.activeElement).toBe(alert);
    // another listener of the same drop moves the focus before the drop is drawn
    const moveFocus = () => emailField().focus();
    window.addEventListener("offline", moveFocus);

    await setOnline(false);
    window.removeEventListener("offline", moveFocus);

    expect(screen.queryByText(CHALLENGE_BLOCKED)).toBeNull();
    expect(document.activeElement).toBe(emailField());
  });

  it("a confirmação que responde com o navegador já sem conexão, antes do evento, não envia", async () => {
    await openPage();
    await answerScript("load");
    fillEmail();
    fireEvent.click(submit());
    await flush();
    expect(execute).toHaveBeenCalledTimes(1);

    online = false;
    act(() => widget.callback("tok"));
    await flush();

    expect(mocks.postAuth).not.toHaveBeenCalled();
    // the send ended: the button is back with its own name, on the same form
    expect(submit().getAttribute("aria-busy")).toBeNull();
    expect(emailField().value).toBe("ana@loja.com");
  });

  it("na volta, o novo pedido do script bloqueado não anuncia o bloqueio antes da resposta", async () => {
    await openPage();
    const added: string[] = [];
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          added.push(node.textContent ?? "");
        }
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
    const timesBlockedCameIn = async () => {
      await act(async () => {
        await new Promise<void>((resolve) => queueMicrotask(resolve));
      });
      return added.filter((text) => text.includes(CHALLENGE_BLOCKED)).length;
    };
    await answerScript("error");
    expect(await timesBlockedCameIn()).toBe(1);
    await setOnline(false);

    await setOnline(true);

    expect(scripts).toHaveLength(2);
    expect(await timesBlockedCameIn()).toBe(1);
    observer.disconnect();
  });

  it("com 'Tentar novamente' em andamento, a queda tira o bloqueio da tela e a volta o mostra ainda tentando", async () => {
    await openPage();
    await answerScript("error");
    fireEvent.click(screen.getByRole("button", { name: TRY_AGAIN }));
    await flush();
    expect(screen.getByRole("button", { name: TRYING_AGAIN })).toBeTruthy();

    await setOnline(false);

    expect(screen.queryByText(CHALLENGE_BLOCKED)).toBeNull();
    expect(screen.queryByRole("button", { name: TRYING_AGAIN })).toBeNull();

    await setOnline(true);

    expect(screen.getByText(CHALLENGE_BLOCKED)).toBeTruthy();
    expect(screen.getByRole("button", { name: TRYING_AGAIN })).toBeTruthy();
  });
});

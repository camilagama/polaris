// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SUPPORT_EMAIL } from "../lib/support-contact";
import { ConfirmEmailPage, ConfirmEmailPanel } from "./confirm-email-page";
import type { AuthAnswer } from "./password-model";
import {
  BACK_TO_SIGN_IN,
  CHALLENGE_BLOCKED,
  CHALLENGE_FAILED,
  CONFIRM_DONE,
  CONFIRM_DONE_TITLE,
  CONFIRM_EXPIRED,
  CONFIRM_NO_LINK,
  EMAIL_LABEL,
  RESEND_BUTTON,
  RESEND_BUTTON_PENDING,
  RESENT,
} from "./password-texts";

const RESEND_PATH = "/api/auth/send-verification-email";

const { postAuth } = vi.hoisted(() => ({ postAuth: vi.fn() }));

vi.mock("./entry-methods", () => ({
  useEntryMethods: () => ({
    methods: { google: true, siteKey: "chave-do-site", state: "ready" },
    retry: vi.fn(),
  }),
}));

vi.mock("./password-model", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./password-model")>()),
  postAuth,
}));

interface WidgetOptions {
  action: string;
  callback: (token: string) => void;
  "error-callback": () => boolean;
  sitekey: string;
}

let widget: WidgetOptions | null = null;
let challengeFails = false;

function installTurnstile() {
  window.turnstile = {
    execute: () => {
      if (challengeFails) {
        widget?.["error-callback"]();
        return;
      }
      widget?.callback("token-da-prova");
    },
    remove: () => undefined,
    render: (_container, options) => {
      widget = options;
      return "w1";
    },
    reset: () => undefined,
  };
}

const heldScripts: HTMLScriptElement[] = [];

/** Holds the challenge script instead of loading it, so the test says when it fails. */
function holdScript() {
  vi.spyOn(document.head, "append").mockImplementation((...nodes) => {
    for (const node of nodes) {
      heldScripts.push(node as HTMLScriptElement);
    }
  });
}

/** A failed load leaves nothing cached in the challenge module; a pending one would reach the next case. */
async function failHeldScripts() {
  await act(async () => {
    for (const script of heldScripts.splice(0)) {
      script.dispatchEvent(new Event("error"));
    }
    await Promise.resolve();
  });
}

function answer(status: number, code: string | null = null): AuthAnswer {
  return { body: null, code, status };
}

function resendButton() {
  return screen.getByRole("button", {
    name: RESEND_BUTTON,
  }) as HTMLButtonElement;
}

function renderPanel() {
  render(
    <ConfirmEmailPanel
      email="ana@example.com"
      intro="Confirme."
      siteKey="chave-do-site"
    />
  );
}

beforeEach(() => {
  widget = null;
  challengeFails = false;
  postAuth.mockReset().mockResolvedValue(answer(200));
  window.history.replaceState({}, "", "/confirmar-email");
  installTurnstile();
});

afterEach(async () => {
  await failHeldScripts();
  cleanup();
  vi.restoreAllMocks();
  Reflect.deleteProperty(window, "turnstile");
});

describe("o reenvio leva a prova do desafio deste site", () => {
  async function expectProvenResend(email: string) {
    await waitFor(() => expect(widget).not.toBeNull());
    await userEvent.click(resendButton());

    expect(await screen.findByText(RESENT)).toBeTruthy();
    expect(widget?.sitekey).toBe("chave-do-site");
    expect(widget?.action).toBe("verification_email");
    expect(postAuth).toHaveBeenLastCalledWith(
      RESEND_PATH,
      { email },
      { turnstileToken: "token-da-prova" }
    );
  }

  it("no painel com o endereço da memória", async () => {
    renderPanel();

    await expectProvenResend("ana@example.com");
  });

  it("na página aberta sem link", async () => {
    render(<ConfirmEmailPage />);
    await userEvent.type(
      await screen.findByLabelText(EMAIL_LABEL),
      "ana@example.com"
    );

    await expectProvenResend("ana@example.com");
  });

  it("na página de um link vencido", async () => {
    postAuth.mockResolvedValueOnce(answer(400, "verification_link_expired"));
    window.history.replaceState({}, "", "/confirmar-email#token=tok-link");
    render(<ConfirmEmailPage />);
    expect(await screen.findByText(CONFIRM_EXPIRED)).toBeTruthy();
    await userEvent.type(screen.getByLabelText(EMAIL_LABEL), "ana@example.com");

    await expectProvenResend("ana@example.com");
  });
});

describe("o botão de reenviar", () => {
  it("fica desligado enquanto o desafio carrega", async () => {
    Reflect.deleteProperty(window, "turnstile");
    holdScript();
    renderPanel();

    expect(resendButton().disabled).toBe(true);

    await failHeldScripts();
    await waitFor(() => expect(resendButton().disabled).toBe(false));
  });

  it("com o desafio bloqueado, diz o motivo a quem chega nele pelo leitor de tela", async () => {
    Reflect.deleteProperty(window, "turnstile");
    holdScript();
    renderPanel();
    await failHeldScripts();
    await screen.findByText(CHALLENGE_BLOCKED);

    const button = resendButton();
    expect(button.getAttribute("aria-disabled")).toBe("true");
    const described = button.getAttribute("aria-describedby") ?? "";
    expect(document.getElementById(described)?.textContent).toBe(
      CHALLENGE_BLOCKED
    );
  });

  it("volta a aceitar o toque depois que o desafio falha", async () => {
    challengeFails = true;
    renderPanel();
    await waitFor(() => expect(widget).not.toBeNull());
    await userEvent.click(resendButton());
    expect((await screen.findByRole("alert")).textContent).toBe(
      CHALLENGE_FAILED
    );

    challengeFails = false;
    await userEvent.click(resendButton());

    expect(await screen.findByText(RESENT)).toBeTruthy();
    expect(postAuth).toHaveBeenCalledTimes(1);
  });

  it("diz que está reenviando e não aceita outro toque até a resposta", async () => {
    let finish: (value: AuthAnswer) => void = () => undefined;
    postAuth.mockReturnValue(
      new Promise<AuthAnswer>((resolve) => {
        finish = resolve;
      })
    );
    renderPanel();
    await waitFor(() => expect(widget).not.toBeNull());

    fireEvent.click(resendButton());

    const pending = (await screen.findByRole("button", {
      name: RESEND_BUTTON_PENDING,
    })) as HTMLButtonElement;
    expect(pending.disabled).toBe(true);
    expect(pending.getAttribute("aria-busy")).toBe("true");

    await act(async () => {
      finish(answer(200));
      await Promise.resolve();
    });
    expect(resendButton().disabled).toBe(false);
  });
});

describe("os caminhos e títulos da confirmação", () => {
  it("o reenvio oferece a volta para a entrada", () => {
    renderPanel();

    const back = screen.getByRole("link", { name: BACK_TO_SIGN_IN });
    expect(back.getAttribute("href")).toBe("/entrar");
  });

  it("a página aberta sem link mostra o endereço do suporte", async () => {
    render(<ConfirmEmailPage />);
    await screen.findByText(CONFIRM_NO_LINK);

    const support = screen.getByRole("link", {
      name: `Escrever para o suporte: ${SUPPORT_EMAIL}`,
    });
    expect(support.getAttribute("href")).toBe(`mailto:${SUPPORT_EMAIL}`);
  });

  it("confirmado o e-mail, o título da tela passa a dizer isso", async () => {
    window.history.replaceState({}, "", "/confirmar-email#token=tok-link");
    render(<ConfirmEmailPage />);
    await screen.findByText(CONFIRM_DONE);

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      CONFIRM_DONE_TITLE
    );
  });
});

// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closedStorePath } from "../lib/closed-store-path";
import { CloseStoreSection } from "./close-store-section";
import {
  BILLING_ON_TEXT,
  CLOSE_BACK_BUTTON,
  CLOSE_CONFIRM_BUTTON,
  CLOSE_OPEN_BUTTON,
  CLOSE_SENDING_BUTTON,
  closeDialogTitle,
  closeGate,
  closeRefusal,
  confirmationLabel,
  NAME_MISSING_TEXT,
  type QueueState,
} from "./closure-model";

const idle = vi.hoisted(() => ({
  closureFacts: vi.fn(),
  online: true,
  organizationId: "org-1",
  queue: {
    counts: { pending: 0, rejected: 0, sending: 0 },
    kind: "counted",
  } as QueueState,
  requestClosure: vi.fn(),
  storeName: "Loja da Ana",
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    organization: {
      closureFacts: idle.closureFacts,
      requestClosure: idle.requestClosure,
    },
  },
}));
vi.mock("../lib/browser-connection", () => ({
  useConnectionOnline: () => idle.online,
}));
vi.mock("./use-device-queue", () => ({
  useDeviceQueue: () => idle.queue,
}));
vi.mock("../lib/current-organization", () => ({
  useCurrentOrganization: () => ({
    billingSelfService: true,
    organization: { name: idle.storeName },
    organizationId: idle.organizationId,
  }),
}));

const STORE_NAME = idle.storeName;
const ORGANIZATION_ID = idle.organizationId;
const EMPTY_QUEUE: QueueState = {
  counts: { pending: 0, rejected: 0, sending: 0 },
  kind: "counted",
};
const SERVER_FAULT = { status: 500 };
const OFFLINE_SENTENCE = /Os aparelhos perdem o acesso sem conexão\./;
const TITLE = { name: closeDialogTitle(STORE_NAME) };
const NAME_FIELD = { name: confirmationLabel(STORE_NAME) };

function deferred() {
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

let replace: ReturnType<typeof vi.fn>;

beforeEach(() => {
  idle.online = true;
  idle.queue = EMPTY_QUEUE;
  idle.requestClosure.mockReset();
  idle.closureFacts.mockReset();
  idle.closureFacts.mockResolvedValue({ renewal: "unknown_or_present" });
  replace = vi.fn();
  vi.spyOn(window, "location", "get").mockReturnValue({
    ...window.location,
    replace,
  } as unknown as Location);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function openDialog() {
  const user = userEvent.setup();
  render(<CloseStoreSection />);
  await user.click(screen.getByRole("button", { name: CLOSE_OPEN_BUTTON }));
  const dialog = await screen.findByRole("dialog", TITLE);
  return { dialog, user };
}

const confirmOf = (dialog: HTMLElement) =>
  within(dialog).getByRole("button", { name: CLOSE_CONFIRM_BUTTON });

const formOf = (dialog: HTMLElement) =>
  dialog.querySelector("form") as HTMLFormElement;

async function typeName(
  dialog: HTMLElement,
  user: ReturnType<typeof userEvent.setup>,
  text: string
) {
  await user.type(within(dialog).getByRole("textbox", NAME_FIELD), text);
}

const gateEnabled = (typed: string, queue: QueueState = EMPTY_QUEUE) =>
  closeGate({ online: true, queue, storeName: STORE_NAME, typed }).enabled;

describe("CloseStoreSection: o botão da seção", () => {
  it("com conexão o botão abre o diálogo de encerrar a loja", async () => {
    await openDialog();
    expect(screen.getByRole("dialog", TITLE)).toBeTruthy();
  });

  it("sem conexão o botão fica desligado e não abre o diálogo", async () => {
    idle.online = false;
    const user = userEvent.setup();
    render(<CloseStoreSection />);
    const open = screen.getByRole("button", { name: CLOSE_OPEN_BUTTON });
    expect(open.getAttribute("aria-disabled")).toBe("true");
    await user.click(open);
    expect(screen.queryByRole("dialog", TITLE)).toBeNull();
  });
});

describe("CloseStoreSection: a porta do nome", () => {
  it("o botão de confirmar só liga com o nome da loja digitado por inteiro", async () => {
    const { dialog, user } = await openDialog();
    expect(gateEnabled("")).toBe(false);
    expect(confirmOf(dialog).getAttribute("aria-disabled")).toBe("true");
    expect(within(dialog).getByText(NAME_MISSING_TEXT)).toBeTruthy();

    await typeName(dialog, user, "Loja da An");
    expect(gateEnabled("Loja da An")).toBe(false);
    expect(confirmOf(dialog).getAttribute("aria-disabled")).toBe("true");
    fireEvent.submit(formOf(dialog));
    expect(idle.requestClosure).not.toHaveBeenCalled();

    await typeName(dialog, user, "a");
    expect(gateEnabled("Loja da Ana")).toBe(true);
    expect(confirmOf(dialog).getAttribute("aria-disabled")).toBeNull();
    expect(within(dialog).queryByText(NAME_MISSING_TEXT)).toBeNull();
  });

  it.each([
    ["a fila ainda não conferida", { kind: "unknown" } as QueueState],
    ["a fila ilegível", { kind: "unreadable" } as QueueState],
  ])(
    "%s bloqueia o encerramento mesmo com o nome certo",
    async (_name, queue) => {
      idle.queue = queue;
      const { dialog, user } = await openDialog();
      await typeName(dialog, user, STORE_NAME);
      expect(gateEnabled(STORE_NAME, queue)).toBe(false);
      expect(confirmOf(dialog).getAttribute("aria-disabled")).toBe("true");

      fireEvent.submit(formOf(dialog));
      expect(idle.requestClosure).not.toHaveBeenCalled();
    }
  );
});

describe("CloseStoreSection: o envio", () => {
  it("manda o nome digitado e a loja uma vez e troca a página para a loja encerrada", async () => {
    idle.requestClosure.mockResolvedValue(undefined);
    const { dialog, user } = await openDialog();
    await typeName(dialog, user, "loja da ana");
    await user.click(confirmOf(dialog));

    await waitFor(() => expect(replace).toHaveBeenCalledTimes(1));
    expect(idle.requestClosure).toHaveBeenCalledTimes(1);
    expect(idle.requestClosure).toHaveBeenCalledWith({
      confirmation: "loja da ana",
      organizationId: ORGANIZATION_ID,
    });
    expect(replace).toHaveBeenCalledWith(
      closedStorePath({ justClosed: true, storeId: ORGANIZATION_ID })
    );
  });

  it("o toque duplo chega antes de o botão desligar e não manda duas vezes", async () => {
    const pending = deferred();
    idle.requestClosure.mockReturnValue(pending.promise);
    const { dialog, user } = await openDialog();
    await typeName(dialog, user, STORE_NAME);

    act(() => {
      fireEvent.submit(formOf(dialog));
      fireEvent.submit(formOf(dialog));
    });
    fireEvent.submit(formOf(dialog));

    expect(idle.requestClosure).toHaveBeenCalledTimes(1);
    pending.resolve();
    await waitFor(() => expect(replace).toHaveBeenCalledTimes(1));
    expect(idle.requestClosure).toHaveBeenCalledTimes(1);
  });

  it("enquanto envia, o campo e os botões ficam desligados e nada fecha o diálogo", async () => {
    const pending = deferred();
    idle.requestClosure.mockReturnValue(pending.promise);
    const { dialog, user } = await openDialog();
    await typeName(dialog, user, STORE_NAME);
    await user.click(confirmOf(dialog));

    const sending = await within(dialog).findByRole("button", {
      name: CLOSE_SENDING_BUTTON,
    });
    expect(sending.getAttribute("aria-busy")).toBe("true");
    expect((sending as HTMLButtonElement).disabled).toBe(true);
    expect(
      (within(dialog).getByRole("textbox", NAME_FIELD) as HTMLInputElement)
        .disabled
    ).toBe(true);
    expect(
      (
        within(dialog).getByRole("button", {
          name: CLOSE_BACK_BUTTON,
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true);
    expect(within(dialog).queryByRole("button", { name: "Fechar" })).toBeNull();

    await user.keyboard("{Escape}");
    fireEvent.click(
      within(dialog).getByRole("button", { name: CLOSE_BACK_BUTTON })
    );
    expect(screen.getByRole("dialog", TITLE)).toBeTruthy();

    pending.resolve();
    await waitFor(() => expect(replace).toHaveBeenCalledTimes(1));
  });
});

describe("CloseStoreSection: a recusa", () => {
  it("mostra a recusa em dúvida, volta o botão e deixa enviar de novo", async () => {
    idle.requestClosure.mockRejectedValueOnce(SERVER_FAULT);
    const { dialog, user } = await openDialog();
    await typeName(dialog, user, STORE_NAME);
    await user.click(confirmOf(dialog));

    const alert = await within(dialog).findByRole("alert");
    expect(alert.textContent).toContain(closeRefusal(SERVER_FAULT).text);
    expect(closeRefusal(SERVER_FAULT).panelLink).toBe(true);
    expect(
      within(alert)
        .getByRole("link", { name: "Ver a loja encerrada" })
        .getAttribute("href")
    ).toBe(closedStorePath());
    expect(replace).not.toHaveBeenCalled();
    const again = within(dialog).getByRole("button", {
      name: CLOSE_CONFIRM_BUTTON,
    });
    expect((again as HTMLButtonElement).disabled).toBe(false);
    expect(again.getAttribute("aria-busy")).toBe("false");
    expect(
      (within(dialog).getByRole("textbox", NAME_FIELD) as HTMLInputElement)
        .disabled
    ).toBe(false);

    idle.requestClosure.mockResolvedValueOnce(undefined);
    await user.click(again);
    await waitFor(() => expect(replace).toHaveBeenCalledTimes(1));
    expect(idle.requestClosure).toHaveBeenCalledTimes(2);
  });

  it("digitar uma letra tira a recusa da tela", async () => {
    idle.requestClosure.mockRejectedValueOnce(SERVER_FAULT);
    const { dialog, user } = await openDialog();
    await typeName(dialog, user, STORE_NAME);
    await user.click(confirmOf(dialog));
    await within(dialog).findByRole("alert");

    await typeName(dialog, user, "x");
    expect(within(dialog).queryByRole("alert")).toBeNull();
  });
});

describe("CloseStoreSection: fechar o diálogo", () => {
  async function typeThenClose(close: "back" | "escape") {
    const { dialog, user } = await openDialog();
    await typeName(dialog, user, STORE_NAME);
    if (close === "back") {
      await user.click(
        within(dialog).getByRole("button", { name: CLOSE_BACK_BUTTON })
      );
    } else {
      await user.keyboard("{Escape}");
    }
    await waitFor(() => expect(screen.queryByRole("dialog", TITLE)).toBeNull());
    return user;
  }

  async function reopen(user: ReturnType<typeof userEvent.setup>) {
    await user.click(screen.getByRole("button", { name: CLOSE_OPEN_BUTTON }));
    const dialog = await screen.findByRole("dialog", TITLE);
    expect(
      (within(dialog).getByRole("textbox", NAME_FIELD) as HTMLInputElement)
        .value
    ).toBe("");
    expect(confirmOf(dialog).getAttribute("aria-disabled")).toBe("true");
    return dialog;
  }

  it("Voltar fecha e esvazia o nome digitado", async () => {
    await reopen(await typeThenClose("back"));
  });

  it("Esc fecha e esvazia o nome digitado", async () => {
    await reopen(await typeThenClose("escape"));
  });

  it("a recusa mostrada não reaparece quando o diálogo abre de novo", async () => {
    idle.requestClosure.mockRejectedValueOnce(SERVER_FAULT);
    const { dialog, user } = await openDialog();
    await typeName(dialog, user, STORE_NAME);
    await user.click(confirmOf(dialog));
    await within(dialog).findByRole("alert");

    await user.click(
      within(dialog).getByRole("button", { name: CLOSE_BACK_BUTTON })
    );
    await waitFor(() => expect(screen.queryByRole("dialog", TITLE)).toBeNull());

    const reopened = await reopen(user);
    expect(within(reopened).queryByRole("alert")).toBeNull();
  });
});

describe("CloseStoreSection: a linha da renovação", () => {
  it("sem renovação dita pelo servidor, o diálogo não traz a última linha e guarda as outras", async () => {
    idle.closureFacts.mockResolvedValue({ renewal: "none" });
    const { dialog } = await openDialog();

    await waitFor(() =>
      expect(within(dialog).queryByText(BILLING_ON_TEXT)).toBeNull()
    );
    expect(idle.closureFacts).toHaveBeenCalledWith(
      { organizationId: ORGANIZATION_ID },
      { signal: expect.any(AbortSignal) }
    );
    expect(within(dialog).getAllByRole("listitem")).toHaveLength(5);
    expect(within(dialog).getByText(OFFLINE_SENTENCE)).toBeTruthy();
  });

  it("com renovação ou sem resposta (carregando ou erro), a linha de hoje fica", async () => {
    idle.closureFacts.mockRejectedValue(new Error("rede"));
    const { dialog } = await openDialog();

    await act(async () => {
      await Promise.resolve();
    });
    expect(within(dialog).getByText(BILLING_ON_TEXT)).toBeTruthy();
    expect(within(dialog).getAllByRole("listitem")).toHaveLength(6);
  });

  it("enquanto o servidor não respondeu, a linha está lá", async () => {
    idle.closureFacts.mockReturnValue(new Promise(() => undefined));
    const { dialog } = await openDialog();

    expect(within(dialog).getByText(BILLING_ON_TEXT)).toBeTruthy();
  });

  it("ao reabrir, a resposta da abertura anterior não vale: a linha volta até o servidor responder de novo", async () => {
    idle.closureFacts.mockResolvedValueOnce({ renewal: "none" });
    const { dialog, user } = await openDialog();
    await waitFor(() =>
      expect(within(dialog).queryByText(BILLING_ON_TEXT)).toBeNull()
    );
    await user.click(
      within(dialog).getByRole("button", { name: CLOSE_BACK_BUTTON })
    );
    await waitFor(() => expect(screen.queryByRole("dialog", TITLE)).toBeNull());

    idle.closureFacts.mockReturnValue(new Promise(() => undefined));
    await user.click(screen.getByRole("button", { name: CLOSE_OPEN_BUTTON }));
    const reopened = await screen.findByRole("dialog", TITLE);

    expect(within(reopened).getByText(BILLING_ON_TEXT)).toBeTruthy();
    expect(idle.closureFacts).toHaveBeenCalledTimes(2);
  });
});

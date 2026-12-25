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
import { CloseStoreSection } from "./close-store-section";
import {
  BILLING_ON_TEXT,
  CLOSE_BACK_BUTTON,
  CLOSE_CONFIRM_BUTTON,
  CLOSE_OPEN_BUTTON,
  CLOSE_SENDING_BUTTON,
  closeDialogTitle,
  confirmationLabel,
  NAME_MISSING_TEXT,
  type QueueState,
} from "./closure-model";

const store = vi.hoisted(() => ({
  billingSelfService: true,
  closureFacts: vi.fn(),
  online: true,
  queue: {
    counts: { pending: 0, rejected: 0, sending: 0 },
    kind: "counted",
  } as QueueState,
  requestClosure: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    organization: {
      closureFacts: store.closureFacts,
      requestClosure: store.requestClosure,
    },
  },
}));
vi.mock("../lib/browser-connection", () => ({
  useConnectionOnline: () => store.online,
}));
vi.mock("./use-device-queue", () => ({
  useDeviceQueue: () => store.queue,
}));
vi.mock("../lib/current-organization", () => ({
  useCurrentOrganization: () => ({
    billingSelfService: store.billingSelfService,
    organization: { name: "Loja da Ana" },
    organizationId: "org-1",
  }),
}));

const STORE_NAME = "Loja da Ana";
const TITLE = { name: closeDialogTitle(STORE_NAME) };
const NAME_FIELD = { name: confirmationLabel(STORE_NAME) };
const EMPTY_QUEUE: QueueState = {
  counts: { pending: 0, rejected: 0, sending: 0 },
  kind: "counted",
};
const SERVER_FAULT = { status: 500 };
const CONNECTION_SENTENCE = /Esta tela precisa de conexão\./;

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, reject, resolve };
}

beforeEach(() => {
  store.billingSelfService = true;
  store.online = true;
  store.queue = EMPTY_QUEUE;
  store.requestClosure.mockReset();
  store.closureFacts.mockReset();
  store.closureFacts.mockResolvedValue({ renewal: "unknown_or_present" });
  vi.spyOn(window, "location", "get").mockReturnValue({
    ...window.location,
    replace: vi.fn(),
  } as unknown as Location);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function openDialog() {
  const user = userEvent.setup();
  const view = render(<CloseStoreSection />);
  await user.click(screen.getByRole("button", { name: CLOSE_OPEN_BUTTON }));
  const dialog = await screen.findByRole("dialog", TITLE);
  return { dialog, user, view };
}

const confirmOf = (dialog: HTMLElement) =>
  within(dialog).getByRole("button", { name: CLOSE_CONFIRM_BUTTON });

const fieldOf = (dialog: HTMLElement) =>
  within(dialog).getByRole("textbox", NAME_FIELD) as HTMLInputElement;

const formOf = (dialog: HTMLElement) =>
  dialog.querySelector("form") as HTMLFormElement;

const describedBy = (element: HTMLElement) =>
  document.getElementById(element.getAttribute("aria-describedby") ?? "")
    ?.textContent;

describe("Encerrar a loja: o que o diálogo diz", () => {
  it("a fila que não deu para conferir aparece num aviso só", async () => {
    store.queue = { kind: "unreadable" };
    const { dialog } = await openDialog();

    expect(within(dialog).getAllByRole("alert")).toHaveLength(1);
    expect(within(dialog).queryByRole("status")).toBeNull();
  });

  it("sem conexão com o diálogo aberto, o botão de encerrar fica desligado e diz que falta conexão", async () => {
    const { dialog, user, view } = await openDialog();
    await user.type(fieldOf(dialog), STORE_NAME);
    store.online = false;
    view.rerender(<CloseStoreSection />);

    expect(confirmOf(dialog).getAttribute("aria-disabled")).toBe("true");
    expect(describedBy(confirmOf(dialog))).toMatch(CONNECTION_SENTENCE);
  });

  it("o campo do nome é descrito pelo motivo enquanto o nome não confere", async () => {
    const { dialog } = await openDialog();

    expect(describedBy(fieldOf(dialog))).toBe(NAME_MISSING_TEXT);
  });

  it("sem autoatendimento de cobrança, abrir o diálogo não pergunta pela renovação", async () => {
    store.billingSelfService = false;
    await openDialog();

    expect(store.closureFacts).not.toHaveBeenCalled();
  });

  it("a resposta atrasada da abertura anterior não tira a linha da cobrança", async () => {
    const first = deferred<{ renewal: string }>();
    store.closureFacts
      .mockReturnValueOnce(first.promise)
      .mockReturnValue(new Promise(() => undefined));
    const { dialog, user } = await openDialog();
    await user.click(
      within(dialog).getByRole("button", { name: CLOSE_BACK_BUTTON })
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await user.click(screen.getByRole("button", { name: CLOSE_OPEN_BUTTON }));
    const reopened = await screen.findByRole("dialog", TITLE);

    await act(async () => {
      first.resolve({ renewal: "none" });
      await first.promise;
    });

    expect(within(reopened).getByText(BILLING_ON_TEXT)).toBeTruthy();
  });
});

describe("Encerrar a loja: durante e depois do envio", () => {
  it("o envio pelo formulário não recarrega a página", async () => {
    const { dialog } = await openDialog();

    const followedByTheBrowser = fireEvent.submit(formOf(dialog));

    expect(followedByTheBrowser).toBe(false);
  });

  it("Esc durante o envio não apaga o nome, e a recusa o encontra digitado", async () => {
    const answer = deferred<void>();
    store.requestClosure.mockReturnValue(answer.promise);
    const { dialog, user } = await openDialog();
    await user.type(fieldOf(dialog), STORE_NAME);
    await user.click(confirmOf(dialog));
    await within(dialog).findByRole("button", { name: CLOSE_SENDING_BUTTON });

    await user.keyboard("{Escape}");
    expect(fieldOf(dialog).value).toBe(STORE_NAME);

    await act(async () => {
      answer.reject(SERVER_FAULT);
      await answer.promise.catch(() => undefined);
    });
    const open = screen.getByRole("dialog", TITLE);
    expect(within(open).getByRole("alert")).toBeTruthy();
    expect(fieldOf(open).value).toBe(STORE_NAME);
  });

  it("enviar de novo tira a recusa anterior enquanto espera a resposta", async () => {
    store.requestClosure
      .mockRejectedValueOnce(SERVER_FAULT)
      .mockReturnValue(new Promise(() => undefined));
    const { dialog, user } = await openDialog();
    await user.type(fieldOf(dialog), STORE_NAME);
    await user.click(confirmOf(dialog));
    await within(dialog).findByRole("alert");

    await user.click(confirmOf(dialog));

    await within(dialog).findByRole("button", { name: CLOSE_SENDING_BUTTON });
    expect(within(dialog).queryByRole("alert")).toBeNull();
  });

  it("um toque fora do diálogo não o fecha nem apaga o nome", async () => {
    const { dialog, user } = await openDialog();
    await user.type(fieldOf(dialog), STORE_NAME);
    const outside = document.querySelector(
      '[data-slot="dialog-overlay"]'
    ) as HTMLElement;

    await user.click(outside);

    expect(screen.getByRole("dialog", TITLE)).toBeTruthy();
    expect(fieldOf(dialog).value).toBe(STORE_NAME);
  });
});

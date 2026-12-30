// @vitest-environment happy-dom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  cloneElement,
  type ReactElement,
  useState,
  useSyncExternalStore,
} from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const tab = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  return {
    listeners,
    online: true,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
});
const cancelSale = vi.fn();
const returnSale = vi.fn();

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionOnline: () =>
    useSyncExternalStore(tab.subscribe, () => tab.online),
}));
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    sale: {
      cancel: (input: unknown) => cancelSale(input),
      return: (input: unknown) => returnSale(input),
    },
  },
}));

const { SaleCancelPanel } = await import("./sale-cancel-panel");
const { SaleReturnPanel } = await import("./sale-return-panel");
const { DISCARDED_ATTEMPT_MESSAGE } = await import("./sale-cancellation-model");

const SALE_ID = "00000000-0000-4000-8000-000000000071";
const NOTE = "Cliente ligou de manhã";
const NOTE_FIELD = { name: /Observação/ };
const REASON_FIELD = { name: /Motivo/ };
const AMOUNT_FIELD = { name: /Devolver agora/ };
const RESTOCK_FIELD = { name: /Volta ao estoque/ };
const BACK_BUTTON = { name: "Voltar" };
const RETRY_BUTTON = { name: "Tentar novamente" };
const DISCARD_REQUEST = { name: "Descartar esta tentativa" };
const DISCARD_CONFIRM = { name: "Descartar tentativa" };
const ROWS = [
  {
    available: 5,
    label: "Camiseta",
    position: 0,
    restocked: 0,
    returned: 0,
    sold: 5,
  },
];

const onClose = vi.fn();
const onSaleChanged = vi.fn();

type User = ReturnType<typeof userEvent.setup>;

/** The note field exists only after a reason is chosen. */
async function writeNote(user: User) {
  await user.click(await screen.findByRole("combobox", REASON_FIELD));
  const options = await screen.findAllByRole("option");
  await user.click(options[1] as HTMLElement);
  await user.type(await screen.findByRole("textbox", NOTE_FIELD), NOTE);
}

const CASES = [
  {
    confirm: { name: "Confirmar cancelamento" },
    async fill(user: User) {
      await writeNote(user);
    },
    giveUp: { name: "Não cancelar" },
    keptFields: [],
    name: "cancelar venda",
    panel: (
      <SaleCancelPanel
        finalFocus={undefined}
        onClose={onClose}
        onSaleChanged={onSaleChanged}
        open
        organizationId="loja-a"
        saleId={SALE_ID}
        saleItemCount={2}
      />
    ),
    review: { name: "Revisar cancelamento" },
    send: cancelSale,
    sentence: "Cancelar a venda precisa de conexão.",
  },
  {
    confirm: { name: "Confirmar devolução" },
    async fill(user: User) {
      await user.type(await screen.findByRole("textbox", AMOUNT_FIELD), "1");
      await writeNote(user);
    },
    giveUp: { name: "Não devolver" },
    keptFields: [AMOUNT_FIELD, RESTOCK_FIELD],
    name: "registrar devolução",
    panel: (
      <SaleReturnPanel
        finalFocus={undefined}
        onClose={onClose}
        onSaleChanged={onSaleChanged}
        open
        organizationId="loja-a"
        paymentParts={1}
        rows={ROWS}
        saleId={SALE_ID}
      />
    ),
    review: { name: "Revisar devolução" },
    send: returnSale,
    sentence: "Registrar a devolução precisa de conexão.",
  },
];

/** The screen that owns the dialog: it closes it when the panel asks. */
function Owner({
  panel,
}: {
  panel: ReactElement<{ onClose: () => void; open: boolean }>;
}) {
  const [open, setOpen] = useState(true);
  return cloneElement(panel, {
    onClose: () => {
      onClose();
      setOpen(false);
    },
    open,
  });
}

function connection(online: boolean) {
  return act(() => {
    tab.online = online;
    for (const listener of tab.listeners) {
      listener();
    }
  });
}

const button = (query: { name: string }) =>
  screen.getByRole("button", query) as HTMLButtonElement;

const noticeTitle = () => screen.queryByText("Sem conexão.");

/** The button is off with a reason: still focusable, and it reads the sentence of the notice. */
function expectOffWithReason(element: HTMLElement, sentence: string) {
  expect(element.getAttribute("aria-disabled")).toBe("true");
  expect(element.hasAttribute("disabled")).toBe(false);
  const reason = document.getElementById(
    element.getAttribute("aria-describedby") ?? ""
  );
  expect(reason?.textContent).toBe(sentence);
}

async function clickAndEnter(user: User, element: HTMLElement) {
  await user.click(element);
  element.focus();
  expect(document.activeElement).toBe(element);
  await user.keyboard("{Enter}");
}

beforeEach(() => {
  tab.online = true;
  cancelSale.mockReset();
  returnSale.mockReset();
  onClose.mockReset();
  onSaleChanged.mockReset();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe.each(CASES)("$name sem conexão", (operation) => {
  const { confirm, fill, giveUp, keptFields, panel, review, send, sentence } =
    operation;

  async function openReview(user: User) {
    render(panel);
    await fill(user);
    await user.click(button(review));
  }

  async function lockOnUnknownOutcome(user: User) {
    send.mockRejectedValueOnce(new TypeError("network"));
    await openReview(user);
    await user.click(button(confirm));
    await screen.findByRole("button", RETRY_BUTTON);
  }

  it("não avisa nos campos, e Revisar segue valendo", async () => {
    const user = userEvent.setup();
    render(panel);
    await fill(user);
    await connection(false);

    expect(noticeTitle()).toBeNull();
    expect(button(giveUp).getAttribute("aria-disabled")).toBeNull();
    expect(button(review).getAttribute("aria-disabled")).toBeNull();

    await user.click(button(review));
    expect(noticeTitle()).not.toBeNull();
    expectOffWithReason(button(confirm), sentence);
  });

  it(`"${giveUp.name}" fecha o diálogo, e nada é enviado nem gasta a chave`, async () => {
    const user = userEvent.setup();
    render(<Owner panel={panel} />);
    await fill(user);
    await connection(false);
    const newId = vi.spyOn(crypto, "randomUUID");

    await user.click(button(giveUp));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(send).not.toHaveBeenCalled();
    expect(newId).not.toHaveBeenCalled();
    expect(onSaleChanged).not.toHaveBeenCalled();
  });

  it("na revisão, o botão de confirmar lê o motivo, e clique e Enter não enviam nem gastam a chave", async () => {
    const user = userEvent.setup();
    await openReview(user);
    await connection(false);
    const newId = vi.spyOn(crypto, "randomUUID");

    expect(noticeTitle()).not.toBeNull();
    expectOffWithReason(button(confirm), sentence);
    await clickAndEnter(user, button(confirm));

    expect(send).not.toHaveBeenCalled();
    expect(newId).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", RETRY_BUTTON)).toBeNull();
    expect(onSaleChanged).not.toHaveBeenCalled();
    // the attempt is not locked: going back still works
    expect(button(BACK_BUTTON).getAttribute("aria-disabled")).toBeNull();
    await user.click(button(BACK_BUTTON));
    expect(screen.getByRole("button", review)).toBeTruthy();
    expect(noticeTitle()).toBeNull();
  });

  it("com a tentativa travada, Tentar novamente não envia e volta com a mesma chave", async () => {
    const user = userEvent.setup();
    await lockOnUnknownOutcome(user);
    await connection(false);

    expectOffWithReason(button(RETRY_BUTTON), sentence);
    await clickAndEnter(user, button(RETRY_BUTTON));
    expect(send).toHaveBeenCalledTimes(1);

    send.mockRejectedValueOnce(new TypeError("network"));
    await connection(true);
    expect(send).toHaveBeenCalledTimes(1);
    expect(button(RETRY_BUTTON).getAttribute("aria-disabled")).toBeNull();
    await user.click(button(RETRY_BUTTON));
    await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
    const [first, second] = send.mock.calls.map(
      ([request]) => (request as { commandId: string }).commandId
    );
    expect(second).toBe(first);
  });

  it("com a tentativa travada e sem conexão, o descarte funciona", async () => {
    const user = userEvent.setup();
    await lockOnUnknownOutcome(user);
    await connection(false);

    expectOffWithReason(button(RETRY_BUTTON), sentence);
    await user.click(button(DISCARD_REQUEST));
    await user.click(button(DISCARD_CONFIRM));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onSaleChanged).toHaveBeenCalledWith({
      message: DISCARDED_ATTEMPT_MESSAGE,
      ok: false,
    });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("na volta da conexão o aviso some, o digitado fica e nada é enviado sozinho", async () => {
    const user = userEvent.setup();
    render(panel);
    await fill(user);
    const typed = () => [
      screen.getByRole("combobox", REASON_FIELD).textContent,
      (screen.getByRole("textbox", NOTE_FIELD) as HTMLTextAreaElement).value,
      ...keptFields.map(
        (field) =>
          (screen.getByRole("textbox", field) as HTMLInputElement).value
      ),
    ];
    const before = typed();
    await user.click(button(review));
    await connection(false);
    await clickAndEnter(user, button(confirm));
    await connection(true);

    expect(noticeTitle()).toBeNull();
    expect(screen.queryByText(sentence)).toBeNull();
    expect(button(confirm).getAttribute("aria-disabled")).toBeNull();
    expect(button(confirm).getAttribute("aria-describedby")).toBeNull();
    expect(send).not.toHaveBeenCalled();

    await user.click(button(BACK_BUTTON));
    expect(typed()).toEqual(before);
    expect(before).toContain(NOTE);

    send.mockRejectedValueOnce(new TypeError("network"));
    await user.click(button(review));
    await user.click(button(confirm));
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ reasonNote: NOTE, saleId: SALE_ID })
    );
  });
});

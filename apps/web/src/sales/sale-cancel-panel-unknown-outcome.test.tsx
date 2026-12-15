// @vitest-environment happy-dom
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const cancelSale = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: { sale: { cancel: (input: unknown) => cancelSale(input) } },
}));

const { SaleCancelPanel } = await import("./sale-cancel-panel");
const { DISCARDED_ATTEMPT_MESSAGE } = await import("./sale-cancellation-model");

const SALE_ID = "00000000-0000-4000-8000-000000000071";
const DIALOG = { name: "Cancelar venda" };
const REVIEW_BUTTON = { name: "Revisar cancelamento" };
const CONFIRM_BUTTON = { name: "Confirmar cancelamento" };
const RETRY_BUTTON = { name: "Tentar novamente" };
const BACK_BUTTON = { name: "Voltar" };
const CLOSE_BUTTON = { name: "Fechar" };
const DISCARD_REQUEST = { name: "Descartar esta tentativa" };
const DISCARD_CONFIRM = { name: "Descartar tentativa" };
const KEEP_ATTEMPT = { name: "Manter tentativa" };
const REASON_FIELD = { name: /Motivo/ };
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const LOCKED_MESSAGE_PATTERN = /Não foi possível confirmar/;

const ACCEPTED = {
  cancellation: {
    cancelledAt: "2026-05-02T12:00:00.000Z",
    cancelledBy: "user_1",
    commandId: "00000000-0000-4000-8000-000000000001",
    id: "88888888-8888-4888-8888-888888888888",
    reasonCode: "entry_error",
    reasonNote: null,
    saleId: SALE_ID,
  },
  replayed: false,
  restocked: [
    {
      position: 0,
      quantity: 2,
      variantId: "22222222-2222-4222-8222-222222222222",
    },
    {
      position: 1,
      quantity: 1,
      variantId: "33333333-3333-4333-8333-333333333333",
    },
  ],
};

const onClose = vi.fn();
const onSaleChanged = vi.fn();

const renderPanel = () =>
  render(
    <SaleCancelPanel
      finalFocus={undefined}
      onClose={onClose}
      onSaleChanged={onSaleChanged}
      open
      organizationId="loja-a"
      saleId={SALE_ID}
      saleItemCount={2}
    />
  );

async function lockOnUnknownOutcome(user: ReturnType<typeof userEvent.setup>) {
  cancelSale.mockRejectedValueOnce(new TypeError("network"));
  renderPanel();
  await screen.findByRole("dialog", DIALOG);
  await user.click(await screen.findByRole("combobox", REASON_FIELD));
  await user.click(
    await screen.findByRole("option", { name: "Erro de lançamento" })
  );
  await user.click(screen.getByRole("button", REVIEW_BUTTON));
  expect(screen.getByRole("button", BACK_BUTTON)).toBeTruthy();
  expect(screen.getByRole("button", CLOSE_BUTTON)).toBeTruthy();
  await user.click(screen.getByRole("button", CONFIRM_BUTTON));
  await screen.findByRole("button", RETRY_BUTTON);
}

beforeEach(() => {
  cancelSale.mockReset();
  onClose.mockReset();
  onSaleChanged.mockReset();
});

afterEach(cleanup);

describe("o painel de cancelar venda sem resposta do servidor", () => {
  it("trava: some o Voltar e o Fechar, o Esc não fecha e o botão vira Tentar novamente", async () => {
    const user = userEvent.setup();
    await lockOnUnknownOutcome(user);
    const dialog = screen.getByRole("dialog", DIALOG);

    expect(cancelSale).toHaveBeenCalledTimes(1);
    expect(within(dialog).queryByRole("button", BACK_BUTTON)).toBeNull();
    expect(within(dialog).queryByRole("button", CLOSE_BUTTON)).toBeNull();
    expect(within(dialog).queryByRole("button", CONFIRM_BUTTON)).toBeNull();
    expect(dialog.textContent).toMatch(LOCKED_MESSAGE_PATTERN);

    await user.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog", DIALOG)).toBeTruthy();
    expect(screen.getByRole("button", RETRY_BUTTON)).toBeTruthy();
  });

  it("Tentar novamente reenvia o mesmo commandId e, aceito, fecha uma vez e avisa a venda", async () => {
    const user = userEvent.setup();
    await lockOnUnknownOutcome(user);
    cancelSale.mockResolvedValueOnce(ACCEPTED);

    await user.click(screen.getByRole("button", RETRY_BUTTON));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));

    expect(cancelSale).toHaveBeenCalledTimes(2);
    const [first, second] = cancelSale.mock.calls.map(
      ([request]) => request as { commandId: string; saleId: string }
    );
    expect(first?.commandId).toMatch(UUID_PATTERN);
    expect(second?.commandId).toBe(first?.commandId);
    expect(second?.saleId).toBe(SALE_ID);
    expect(onSaleChanged).toHaveBeenCalledTimes(1);
    expect(onSaleChanged).toHaveBeenCalledWith({
      message: expect.stringContaining("Venda cancelada"),
      ok: true,
    });
  });

  it("descartar a tentativa pede confirmação e só então fecha, avisando que a venda pode ter mudado", async () => {
    const user = userEvent.setup();
    await lockOnUnknownOutcome(user);

    await user.click(screen.getByRole("button", DISCARD_REQUEST));
    expect(onClose).not.toHaveBeenCalled();
    expect(onSaleChanged).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", KEEP_ATTEMPT));
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole("button", DISCARD_REQUEST)).toBeTruthy();

    await user.click(screen.getByRole("button", DISCARD_REQUEST));
    await user.click(screen.getByRole("button", DISCARD_CONFIRM));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onSaleChanged).toHaveBeenCalledTimes(1);
    expect(onSaleChanged).toHaveBeenCalledWith({
      message: DISCARDED_ATTEMPT_MESSAGE,
      ok: false,
    });
    expect(cancelSale).toHaveBeenCalledTimes(1);
  });
});

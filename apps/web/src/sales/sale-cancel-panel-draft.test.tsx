// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useCallback, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hasUnsentWork } from "../lib/unsent-work";

const cancelSale = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: { sale: { cancel: (input: unknown) => cancelSale(input) } },
}));

const { SaleCancelPanel } = await import("./sale-cancel-panel");
const { CANCELLATION_EXPLANATION } = await import("./sale-cancellation-model");

const SALE_ID = "00000000-0000-4000-8000-000000000071";
const DIALOG = { name: "Cancelar venda" };
const REASON_FIELD = { name: /Motivo/ };
const REASON_OPTION = { name: "Erro de lançamento" };
const NOTE_FIELD = { name: /Observação/ };
const REVIEW_BUTTON = { name: "Revisar cancelamento" };
const CONFIRM_BUTTON = { name: "Confirmar cancelamento" };
const RETRY_BUTTON = { name: "Tentar novamente" };
const GIVE_UP_BUTTON = { name: "Não cancelar" };
const DISCARD_REQUEST = { name: "Descartar esta tentativa" };
const DISCARD_CONFIRM = { name: "Descartar tentativa" };
const REOPEN_BUTTON = { name: "Abrir de novo" };

const onSaleChanged = vi.fn();

/** The page's part of the contract: it holds `open` and closes the dialog when the panel asks. */
function Screen() {
  const [open, setOpen] = useState(true);
  const handleClose = useCallback(() => setOpen(false), []);
  const handleReopen = useCallback(() => setOpen(true), []);
  return (
    <>
      <button onClick={handleReopen} type="button">
        Abrir de novo
      </button>
      <SaleCancelPanel
        finalFocus={undefined}
        onClose={handleClose}
        onSaleChanged={onSaleChanged}
        open={open}
        organizationId="loja-a"
        saleId={SALE_ID}
        saleItemCount={2}
      />
    </>
  );
}

type User = ReturnType<typeof userEvent.setup>;

async function chooseReason(user: User) {
  await user.click(await screen.findByRole("combobox", REASON_FIELD));
  await user.click(await screen.findByRole("option", REASON_OPTION));
}

function reasonShown(): string {
  return screen.getByRole("combobox", REASON_FIELD).textContent ?? "";
}

async function reopen(user: User) {
  await waitFor(() => expect(screen.queryByRole("dialog", DIALOG)).toBeNull());
  await user.click(screen.getByRole("button", REOPEN_BUTTON));
  await screen.findByRole("dialog", DIALOG);
}

async function review(user: User) {
  await user.click(screen.getByRole("button", REVIEW_BUTTON));
  await screen.findByRole("button", CONFIRM_BUTTON);
}

beforeEach(() => {
  cancelSale.mockReset();
  onSaleChanged.mockReset();
});

afterEach(cleanup);

describe("o rascunho do cancelamento", () => {
  it("o motivo escolhido conta como trabalho não enviado, até Não cancelar", async () => {
    const user = userEvent.setup();
    render(<Screen />);
    await screen.findByRole("dialog", DIALOG);
    expect(hasUnsentWork()).toBe(false);

    await chooseReason(user);
    expect(hasUnsentWork()).toBe(true);

    await user.click(screen.getByRole("button", GIVE_UP_BUTTON));
    await waitFor(() => expect(hasUnsentWork()).toBe(false));
  });

  it("depois de um Não cancelar, o Esc seguinte volta a guardar o motivo", async () => {
    const user = userEvent.setup();
    render(<Screen />);
    await chooseReason(user);
    await user.click(screen.getByRole("button", GIVE_UP_BUTTON));
    await reopen(user);
    expect(reasonShown()).not.toContain("Erro de lançamento");

    await chooseReason(user);
    await user.keyboard("{Escape}");
    await reopen(user);

    expect(reasonShown()).toContain("Erro de lançamento");
  });

  it("descartada a tentativa sem resposta, o formulário reabre em branco", async () => {
    cancelSale.mockRejectedValueOnce(new TypeError("network"));
    const user = userEvent.setup();
    render(<Screen />);
    await chooseReason(user);
    await review(user);
    await user.click(screen.getByRole("button", CONFIRM_BUTTON));
    await user.click(await screen.findByRole("button", DISCARD_REQUEST));
    await user.click(screen.getByRole("button", DISCARD_CONFIRM));
    await reopen(user);

    expect(screen.queryByRole("button", RETRY_BUTTON)).toBeNull();
    expect(reasonShown()).not.toContain("Erro de lançamento");
  });
});

describe("a revisão e o aviso do cancelamento", () => {
  it("diz o efeito uma vez só", async () => {
    const user = userEvent.setup();
    render(<Screen />);
    await chooseReason(user);
    await review(user);

    const text = screen.getByRole("dialog", DIALOG).textContent ?? "";
    expect(text.split(CANCELLATION_EXPLANATION)).toHaveLength(2);
  });

  it("observação só de espaços não vira uma linha vazia", async () => {
    const user = userEvent.setup();
    render(<Screen />);
    await chooseReason(user);
    await user.type(screen.getByRole("textbox", NOTE_FIELD), "   ");
    await review(user);

    expect(screen.getByRole("dialog", DIALOG).textContent).not.toContain(
      "Observação:"
    );
  });

  it("diz quantos itens voltaram quando um deles não volta ao estoque", async () => {
    cancelSale.mockResolvedValueOnce({
      replayed: false,
      restocked: [{ position: 0, quantity: 1 }],
    });
    const user = userEvent.setup();
    render(<Screen />);
    await chooseReason(user);
    await review(user);
    await user.click(screen.getByRole("button", CONFIRM_BUTTON));

    await waitFor(() =>
      expect(onSaleChanged).toHaveBeenCalledWith({
        message: expect.stringContaining("em 1 de 2 itens"),
        ok: true,
      })
    );
  });
});

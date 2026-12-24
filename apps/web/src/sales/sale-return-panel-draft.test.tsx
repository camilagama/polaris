// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useCallback, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hasUnsentWork } from "../lib/unsent-work";

const returnSale = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: { sale: { return: (input: unknown) => returnSale(input) } },
}));

const { SaleReturnPanel } = await import("./sale-return-panel");
const { DISCARDED_ATTEMPT_MESSAGE } = await import("./sale-cancellation-model");
const { returnExplanation } = await import("./sale-return-model");

const SALE_ID = "00000000-0000-4000-8000-000000000071";
const DIALOG = { name: "Registrar devolução" };
const AMOUNT_FIELD = { name: /Devolver agora/ };
const REVIEW_BUTTON = { name: "Revisar devolução" };
const CONFIRM_BUTTON = { name: "Confirmar devolução" };
const RETRY_BUTTON = { name: "Tentar novamente" };
const BACK_BUTTON = { name: "Voltar" };
const GIVE_UP_BUTTON = { name: "Não devolver" };
const CLOSE_BUTTON = { name: "Fechar" };
const DISCARD_REQUEST = { name: "Descartar esta tentativa" };
const DISCARD_CONFIRM = { name: "Descartar tentativa" };
const REOPEN_BUTTON = { name: "Abrir de novo" };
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
const ACCEPTED = {
  lines: [{ restockedQuantity: 0, returnedQuantity: 1 }],
  replayed: false,
};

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
      <SaleReturnPanel
        finalFocus={undefined}
        onClose={handleClose}
        onSaleChanged={onSaleChanged}
        open={open}
        organizationId="loja-a"
        paymentParts={1}
        rows={ROWS}
        saleId={SALE_ID}
      />
    </>
  );
}

type User = ReturnType<typeof userEvent.setup>;

async function amountField(): Promise<HTMLInputElement> {
  return (await screen.findByRole("textbox", AMOUNT_FIELD)) as HTMLInputElement;
}

async function review(user: User) {
  await user.type(await amountField(), "1");
  await user.click(screen.getByRole("button", REVIEW_BUTTON));
}

async function lockOnUnknownOutcome(user: User) {
  returnSale.mockRejectedValueOnce(new TypeError("network"));
  await review(user);
  await user.click(screen.getByRole("button", CONFIRM_BUTTON));
  await screen.findByRole("button", RETRY_BUTTON);
}

async function reopen(user: User) {
  await waitFor(() => expect(screen.queryByRole("dialog", DIALOG)).toBeNull());
  await user.click(screen.getByRole("button", REOPEN_BUTTON));
  await screen.findByRole("dialog", DIALOG);
}

beforeEach(() => {
  returnSale.mockReset();
  onSaleChanged.mockReset();
});

afterEach(cleanup);

describe("o rascunho da devolução", () => {
  it("o que foi digitado conta como trabalho não enviado, até Não devolver", async () => {
    const user = userEvent.setup();
    render(<Screen />);
    await amountField();
    expect(hasUnsentWork()).toBe(false);

    await user.type(await amountField(), "1");
    expect(hasUnsentWork()).toBe(true);

    await user.click(screen.getByRole("button", GIVE_UP_BUTTON));
    await waitFor(() => expect(hasUnsentWork()).toBe(false));
  });

  it("depois de um Não devolver, o Esc seguinte volta a guardar o que foi digitado", async () => {
    const user = userEvent.setup();
    render(<Screen />);
    await user.type(await amountField(), "1");
    await user.click(screen.getByRole("button", GIVE_UP_BUTTON));
    await reopen(user);
    expect((await amountField()).value).toBe("");

    await user.type(await amountField(), "2");
    await user.keyboard("{Escape}");
    await reopen(user);

    expect((await amountField()).value).toBe("2");
  });

  it("aceita a devolução, o formulário reabre em branco", async () => {
    returnSale.mockResolvedValueOnce(ACCEPTED);
    const user = userEvent.setup();
    render(<Screen />);
    await review(user);
    await user.click(screen.getByRole("button", CONFIRM_BUTTON));
    await waitFor(() => expect(onSaleChanged).toHaveBeenCalledTimes(1));
    await reopen(user);

    expect((await amountField()).value).toBe("");
    expect(screen.getByRole("button", REVIEW_BUTTON)).toBeTruthy();
  });

  it("descartar a tentativa avisa sem tom de sucesso, e o formulário reabre em branco", async () => {
    const user = userEvent.setup();
    render(<Screen />);
    await lockOnUnknownOutcome(user);

    await user.click(screen.getByRole("button", DISCARD_REQUEST));
    await user.click(screen.getByRole("button", DISCARD_CONFIRM));

    expect(onSaleChanged).toHaveBeenCalledWith({
      message: DISCARDED_ATTEMPT_MESSAGE,
      ok: false,
    });
    await reopen(user);
    expect(screen.queryByRole("button", RETRY_BUTTON)).toBeNull();
    expect((await amountField()).value).toBe("");
  });
});

describe("os dois passos da devolução", () => {
  it("sem resposta do servidor não há Fechar e o Esc não fecha", async () => {
    const user = userEvent.setup();
    render(<Screen />);
    await amountField();
    expect(screen.getByRole("button", CLOSE_BUTTON)).toBeTruthy();

    await lockOnUnknownOutcome(user);
    expect(screen.queryByRole("button", CLOSE_BUTTON)).toBeNull();

    await user.keyboard("{Escape}");
    expect(screen.getByRole("dialog", DIALOG)).toBeTruthy();
    expect(screen.getByRole("button", RETRY_BUTTON)).toBeTruthy();
  });

  it("na revisão a explicação sai da tela", async () => {
    const explanation = returnExplanation(1);
    const user = userEvent.setup();
    render(<Screen />);
    await amountField();
    expect(screen.getByRole("dialog", DIALOG).textContent).toContain(
      explanation
    );

    await review(user);

    expect(screen.getByRole("button", CONFIRM_BUTTON)).toBeTruthy();
    expect(screen.getByRole("dialog", DIALOG).textContent).not.toContain(
      explanation
    );
  });

  it("Voltar leva o foco ao primeiro campo", async () => {
    const user = userEvent.setup();
    render(<Screen />);
    await review(user);

    await user.click(screen.getByRole("button", BACK_BUTTON));

    const field = await amountField();
    await waitFor(() => expect(document.activeElement?.id).toBe(field.id));
  });
});

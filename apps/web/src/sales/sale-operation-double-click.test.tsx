// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const cancelSale = vi.fn();
const returnSale = vi.fn();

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

const NOOP = () => undefined;
const SALE_ID = "00000000-0000-4000-8000-000000000072";
const BACK = { name: "Voltar" };
const GIVE_UP = { name: /^Não (cancelar|devolver)$/ };
const REASON_FIELD = { name: /Motivo/ };
const NOTE_FIELD = { name: /Observação/ };
const AMOUNT_FIELD = { name: /Devolver agora/ };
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

type User = ReturnType<typeof userEvent.setup>;

const FLOWS = [
  {
    confirm: { name: "Confirmar cancelamento" },
    dialog: { name: "Cancelar venda" },
    async fill(user: User) {
      await user.click(screen.getByRole("combobox", REASON_FIELD));
      await user.click(screen.getByRole("option", { name: "Outro" }));
      await user.type(screen.getByRole("textbox", NOTE_FIELD), "rascunho");
    },
    kept: () =>
      expect(
        screen.getByRole<HTMLTextAreaElement>("textbox", NOTE_FIELD).value
      ).toBe("rascunho"),
    render: () =>
      render(
        <SaleCancelPanel
          finalFocus={undefined}
          onClose={onClose}
          onSaleChanged={NOOP}
          open
          organizationId="loja-a"
          saleId={SALE_ID}
          saleItemCount={1}
        />
      ),
    review: { name: "Revisar cancelamento" },
    send: cancelSale,
    title: "Cancelar venda",
  },
  {
    confirm: { name: "Confirmar devolução" },
    dialog: { name: "Registrar devolução" },
    async fill(user: User) {
      await user.type(screen.getByRole("textbox", AMOUNT_FIELD), "1");
    },
    kept: () =>
      expect(
        screen.getByRole<HTMLInputElement>("textbox", AMOUNT_FIELD).value
      ).toBe("1"),
    render: () =>
      render(
        <SaleReturnPanel
          finalFocus={undefined}
          onClose={onClose}
          onSaleChanged={NOOP}
          open
          organizationId="loja-a"
          paymentParts={1}
          rows={ROWS}
          saleId={SALE_ID}
        />
      ),
    review: { name: "Revisar devolução" },
    send: returnSale,
    title: "Registrar devolução",
  },
];

const onClose = vi.fn();
let clock = 0;

/** A finger on the button, as Android Chrome reports it: every tap is a click of its own (`detail` 1). */
const tap = (user: User, target: Element) =>
  user.pointer({ keys: "[TouchA]", target });

beforeEach(() => {
  // the stamp of an event is `performance.now()`: the test says how long passes between two taps
  clock = 1000;
  vi.spyOn(performance, "now").mockImplementation(() => clock);
  cancelSale.mockReset().mockReturnValue(new Promise(NOOP));
  returnSale.mockReset().mockReturnValue(new Promise(NOOP));
  onClose.mockReset();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe.each(FLOWS)(
  "$title: o toque repetido não passa da revisão",
  (flow) => {
    async function open() {
      const user = userEvent.setup({ delay: null });
      flow.render();
      await screen.findByRole("dialog", flow.dialog);
      await flow.fill(user);
      return user;
    }

    it("um clique duplo em 'Revisar' para na revisão; o clique seguinte envia uma vez", async () => {
      const user = await open();
      await user.dblClick(screen.getByRole("button", flow.review));
      expect(flow.send).not.toHaveBeenCalled();
      expect(screen.getByRole("button", flow.confirm)).toBeTruthy();

      await user.click(screen.getByRole("button", flow.confirm));
      expect(flow.send).toHaveBeenCalledTimes(1);
    });

    it("um clique duplo em 'Voltar' volta aos campos, com o diálogo e o rascunho", async () => {
      const user = await open();
      await user.click(screen.getByRole("button", flow.review));
      await user.dblClick(screen.getByRole("button", BACK));
      expect(onClose).not.toHaveBeenCalled();
      expect(screen.getByRole("button", flow.review)).toBeTruthy();
      flow.kept();
    });

    it("dois toques rápidos em 'Revisar' param na revisão; o toque depois de ler envia uma vez", async () => {
      const user = await open();
      await tap(user, screen.getByRole("button", flow.review));
      clock += 200;
      await tap(user, screen.getByRole("button", flow.confirm));
      expect(flow.send).not.toHaveBeenCalled();

      clock += 800;
      await tap(user, screen.getByRole("button", flow.confirm));
      expect(flow.send).toHaveBeenCalledTimes(1);
    });

    it("dois toques rápidos em 'Voltar' voltam aos campos, com o diálogo e o rascunho", async () => {
      const user = await open();
      await tap(user, screen.getByRole("button", flow.review));
      clock += 800;
      await tap(user, screen.getByRole("button", BACK));
      clock += 200;
      await tap(user, screen.getByRole("button", GIVE_UP));
      expect(onClose).not.toHaveBeenCalled();
      expect(screen.getByRole("button", flow.review)).toBeTruthy();
      flow.kept();
    });

    it("um segundo toque que encosta no botão antigo e só clica no novo também não envia", async () => {
      const user = await open();
      await tap(user, screen.getByRole("button", flow.review));
      clock += 100;
      // the browser gave the pointer to the button before the swap: the new one gets the click alone
      fireEvent.click(screen.getByRole("button", flow.confirm), { detail: 1 });
      expect(flow.send).not.toHaveBeenCalled();
    });

    it("o toque dado depois de ler envia, mesmo que o aparelho o conte como segundo", async () => {
      const user = await open();
      await tap(user, screen.getByRole("button", flow.review));
      clock += 2800;
      const confirm = screen.getByRole("button", flow.confirm);
      fireEvent.pointerDown(confirm, { pointerType: "touch" });
      fireEvent.click(confirm, { detail: 2 });
      expect(flow.send).toHaveBeenCalledTimes(1);
    });

    it("o toque vale a partir de 500 ms depois da troca, e não antes", async () => {
      const user = await open();
      await tap(user, screen.getByRole("button", flow.review));
      clock += 499;
      await tap(user, screen.getByRole("button", flow.confirm));
      expect(flow.send).not.toHaveBeenCalled();

      clock += 1;
      await tap(user, screen.getByRole("button", flow.confirm));
      expect(flow.send).toHaveBeenCalledTimes(1);
    });

    it("a caneta, que pode contar cada toque como um, também é julgada pelo tempo", async () => {
      const user = await open();
      await tap(user, screen.getByRole("button", flow.review));
      clock += 800;
      await tap(user, screen.getByRole("button", BACK));
      await tap(user, screen.getByRole("button", flow.review));
      clock += 200;
      const confirm = screen.getByRole("button", flow.confirm);
      fireEvent.pointerDown(confirm, { pointerType: "pen" });
      fireEvent.click(confirm, { detail: 1 });
      expect(flow.send).not.toHaveBeenCalled();
    });

    it("o mouse depois do dedo é julgado como mouse, sem esperar", async () => {
      const user = await open();
      await tap(user, screen.getByRole("button", flow.review));
      clock += 100;
      const confirm = screen.getByRole("button", flow.confirm);
      fireEvent.pointerDown(confirm, { pointerType: "mouse" });
      fireEvent.click(confirm, { detail: 1 });
      expect(flow.send).toHaveBeenCalledTimes(1);
    });

    it("o teclado confirma sem espera, também depois de um toque em 'Revisar'", async () => {
      const user = await open();
      await tap(user, screen.getByRole("button", flow.review));
      screen.getByRole("button", flow.confirm).focus();
      await user.keyboard("{Enter}");
      expect(flow.send).toHaveBeenCalledTimes(1);
    });
  }
);

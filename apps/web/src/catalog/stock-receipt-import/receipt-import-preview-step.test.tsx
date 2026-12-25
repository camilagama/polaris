// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { IMPORT_OFFLINE_ID } from "../product-import/import-frame";
import { ImportModeChoice, ReceiptImportBody } from "./receipt-import-body";
import type { ReceiptPlan } from "./receipt-import-model";
import type { ReceiptPlanRow } from "./receipt-send";
import type {
  ReceiptImportActions,
  ReceiptImportState,
} from "./use-receipt-import";

const ready: ReceiptPlanRow = {
  balanceAfter: 8,
  balanceBefore: 5,
  commandId: "command-2",
  productId: "product-2",
  productName: "Camiseta",
  quantity: 3,
  rowNumber: 2,
  source: { name: "Camiseta", quantity: "3", unitCost: "10,00" },
  unitCost: "10.00",
  variantId: "variant-2",
};

const refused: ReceiptPlan["refused"][number] = {
  errors: [{ column: null, message: "Produto não encontrado" }],
  rowNumber: 3,
  source: { name: "Fantasma", quantity: "2", unitCost: "5,00" },
};

const planOf = (patch: Partial<ReceiptPlan>): ReceiptPlan => ({
  ignoredHeaders: [],
  ready: [ready],
  refused: [],
  today: "2026-12-19",
  total: 1,
  ...patch,
});

const CONFIRM_ONE = "Dar entrada em 1 produto";
const CONFIRM_NONE = "Dar entrada em 0 produtos";
const ALL_TAB = /^Todas/;
const ERROR_TAB = /^Com erro/;
const RECEIPT_RADIO = /^Dar entrada/;

const back = vi.fn();
const confirm = vi.fn();
const actions = { back, confirm } as unknown as ReceiptImportActions;

function renderPreview(plan: ReceiptPlan, online = true) {
  const state: ReceiptImportState = {
    file: null,
    fileProblem: null,
    pace: null,
    plan,
    reading: false,
    run: null,
    step: { kind: "preview" },
  };
  return render(
    <ReceiptImportBody
      actions={actions}
      bodyRef={null}
      offline={online ? null : <p id={IMPORT_OFFLINE_ID}>Sem conexão</p>}
      onClose={vi.fn()}
      online={online}
      onStop={vi.fn()}
      state={state}
      stopping={false}
      timeZone="America/Sao_Paulo"
    />
  );
}

const button = (name: string) => screen.getByRole("button", { name });
const rowNamed = (name: string) =>
  screen.queryAllByRole("cell", { name }).length > 0;

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("the choice between products and entry", () => {
  it("does not change while the file is being read", () => {
    const onChange = vi.fn();
    const choice = (disabled: boolean) => (
      <ImportModeChoice
        disabled={disabled}
        mode="products"
        onChange={onChange}
      />
    );
    const receipts = () => screen.getByRole("radio", { name: RECEIPT_RADIO });
    const view = render(choice(true));

    fireEvent.click(receipts());
    expect(onChange).not.toHaveBeenCalled();

    view.rerender(choice(false));
    fireEvent.click(receipts());
    expect(onChange).toHaveBeenCalledWith("receipts");
  });
});

describe("the preview of an entry by file", () => {
  it("opens on the rows with error when there is one, and shows every row on Todas", () => {
    renderPreview(planOf({ refused: [refused], total: 2 }));

    expect(
      screen.getByRole("tab", { name: ERROR_TAB }).getAttribute("aria-selected")
    ).toBe("true");
    expect(rowNamed("Fantasma")).toBe(true);
    expect(rowNamed("Camiseta")).toBe(false);

    fireEvent.click(screen.getByRole("tab", { name: ALL_TAB }));
    expect(rowNamed("Fantasma")).toBe(true);
    expect(rowNamed("Camiseta")).toBe(true);
  });

  it("has no filter when no row has an error", () => {
    renderPreview(planOf({}));

    expect(screen.queryByRole("tablist")).toBeNull();
    expect(rowNamed("Camiseta")).toBe(true);
  });

  it("names the column of the file that is not used", () => {
    renderPreview(planOf({ ignoredHeaders: ["Cor"] }));

    expect(screen.getByText("A coluna “Cor” não é usada.")).toBeTruthy();
  });

  it("goes back to the file on Voltar, without confirming", () => {
    renderPreview(planOf({}));

    fireEvent.click(button("Voltar"));

    expect(back).toHaveBeenCalledTimes(1);
    expect(confirm).not.toHaveBeenCalled();
  });

  it("confirms once with rows ready and a connection", () => {
    renderPreview(planOf({}));

    fireEvent.click(button(CONFIRM_ONE));

    expect(confirm).toHaveBeenCalledTimes(1);
  });

  it("keeps the entry off with no connection, points at the offline notice and sends nothing", () => {
    renderPreview(planOf({}), false);
    const send = button(CONFIRM_ONE);

    expect(send.getAttribute("aria-disabled")).toBe("true");
    expect(send.getAttribute("aria-describedby")).toBe(IMPORT_OFFLINE_ID);
    fireEvent.click(send);
    expect(confirm).not.toHaveBeenCalled();
  });

  it("keeps the entry off with no row that can enter and says why on the button", () => {
    renderPreview(planOf({ ready: [], refused: [refused] }));
    const send = button(CONFIRM_NONE);
    const why = send.getAttribute("aria-describedby") ?? "";

    expect(send.getAttribute("aria-disabled")).toBe("true");
    expect(document.getElementById(why)?.textContent).toContain(
      "Nenhuma linha do arquivo pode entrar."
    );
    fireEvent.click(send);
    expect(confirm).not.toHaveBeenCalled();
  });
});

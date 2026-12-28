// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ImportReadyRow, ImportSourceCells } from "../product-import-rows";
import type { ImportPlan } from "./import-model";
import { ImportPreviewStep } from "./import-preview-step";

/**
 * Step 2 with files whose numbers differ from one another: more than one row of a situation, fewer rows to send than
 * rows in the file, one single row to send. And what each line of the table and the notices of the file say.
 */

afterEach(cleanup);

const OPENING_STOCK = /O estoque informado é de abertura/;
const NOTHING_TO_IMPORT = "Nenhuma linha do arquivo pode entrar.";
const ONE_PRODUCT_DURATION = /^Importar 1 produto leva /;
const TWO_PRODUCTS_DURATION = /^Importar 2 produtos leva /;
const MORE_THAN_200 = /São mais de 200 produtos/;
const WITH_STOCK = { quantity: 3, unitCost: null };

const source = (name: string): ImportSourceCells => ({
  category: "",
  description: "",
  listPrice: "",
  name,
  quantity: "",
  unitCost: "",
});

const ready = (
  n: number,
  overrides: Partial<ImportReadyRow> = {}
): ImportReadyRow => ({
  categoryId: null,
  description: null,
  initialStock: null,
  listPrice: null,
  name: `Produto ${n}`,
  rowNumber: n,
  source: source(`Produto ${n}`),
  ...overrides,
});

const refused = (n: number) => ({
  errors: [{ column: "name" as const, message: "Informe o nome." }],
  rowNumber: n,
  source: source(`Recusado ${n}`),
});

const planOf = (overrides: Partial<ImportPlan>): ImportPlan => ({
  aliasedHeaders: [],
  categoryWarningRows: new Set(),
  duplicates: [],
  existing: [],
  ignoredHeaders: [],
  overLimit: [],
  refused: [],
  room: null,
  sources: new Map(),
  toSend: [],
  total: 0,
  ...overrides,
});

function draw(plan: ImportPlan) {
  render(
    <ImportPreviewStep
      bodyRef={createRef<HTMLDivElement>()}
      limitHelp={null}
      offline={null}
      onBack={vi.fn()}
      onConfirm={vi.fn()}
      online
      plan={plan}
    />
  );
}

const bodyRows = () =>
  screen
    .getAllByRole("row")
    .filter((line) => !line.closest("thead"))
    .map((line) => line.textContent ?? "");

describe("ImportPreviewStep: the filters with more than one row", () => {
  it("counts every row of a situation in its filter", () => {
    draw(
      planOf({
        existing: [ready(4), ready(5), ready(6)],
        refused: [refused(2), refused(3)],
        total: 5,
      })
    );
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
      "Todas (5)",
      "Com erro (2)",
      "Já existem (3)",
    ]);
    expect(bodyRows()).toHaveLength(2);
  });
});

describe("ImportPreviewStep: what each line says", () => {
  it("says the row, the name, the mark and the reason", async () => {
    const user = userEvent.setup();
    draw(planOf({ existing: [ready(3)], refused: [refused(2)], total: 2 }));
    expect(bodyRows()).toEqual(["2Recusado 2ErroNome: Informe o nome."]);
    await user.click(screen.getByRole("tab", { name: "Já existem (1)" }));
    expect(bodyRows()).toEqual([
      "3Produto 3Já existeJá existe um produto com este nome. Fica como está.",
    ]);
  });
});

describe("ImportPreviewStep: the numbers are of what will be sent", () => {
  it("gives the duration of one product, not that nothing can enter", () => {
    draw(planOf({ refused: [refused(2)], toSend: [ready(3)], total: 2 }));
    expect(screen.getByText(ONE_PRODUCT_DURATION)).toBeTruthy();
    expect(screen.queryByText(NOTHING_TO_IMPORT)).toBeNull();
  });

  it("times the rows to send, not the rows of the file", () => {
    draw(
      planOf({
        refused: [refused(2)],
        toSend: [ready(3), ready(4)],
        total: 3,
      })
    );
    expect(screen.getByText(TWO_PRODUCTS_DURATION)).toBeTruthy();
  });

  it("does not advise smaller files for 200 products to send in a longer file", () => {
    draw(
      planOf({
        refused: [refused(2)],
        toSend: Array.from({ length: 200 }, (_, index) => ready(index + 3)),
        total: 201,
      })
    );
    expect(screen.queryByText(MORE_THAN_200)).toBeNull();
  });
});

describe("ImportPreviewStep: the notices of the file", () => {
  it("says nothing of opening stock when only rows left out have a quantity", () => {
    draw(
      planOf({
        existing: [ready(2, { initialStock: WITH_STOCK })],
        overLimit: [ready(4, { initialStock: WITH_STOCK })],
        room: 1,
        toSend: [ready(3)],
        total: 3,
      })
    );
    expect(screen.queryByText(OPENING_STOCK)).toBeNull();
  });

  it("writes the note of a single column that is not used", () => {
    draw(planOf({ ignoredHeaders: ["Marca"], toSend: [ready(2)], total: 1 }));
    expect(screen.getByText("A coluna “Marca” não é usada.")).toBeTruthy();
  });
});

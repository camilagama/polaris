// @vitest-environment happy-dom
import { cleanup, render, screen, within } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, describe, expect, it } from "vitest";
import type {
  ImportReadyRow,
  ImportRefusedRow,
  ImportSourceCells,
} from "../product-import-rows";
import { createImportRun } from "../product-import-send";
import type { ImportPlan } from "./import-model";
import { ImportResultStep } from "./import-result-step";

const noop = () => undefined;

afterEach(cleanup);

const cells = (name: string): ImportSourceCells => ({
  category: "",
  description: "",
  listPrice: "10,00",
  name,
  quantity: "",
  unitCost: "",
});

const ready = (rowNumber: number, name: string): ImportReadyRow => ({
  categoryId: null,
  description: null,
  initialStock: null,
  listPrice: "10.00",
  name,
  rowNumber,
  source: cells(name),
});

/** Row 2 refused by the file (its name only spaces), row 3 entered, row 4 with no answer, row 5 over the plan. */
function draw(bodyRef = createRef<HTMLDivElement>()) {
  const refused: ImportRefusedRow = {
    errors: [{ column: "listPrice", message: "Preço inválido." }],
    rowNumber: 2,
    source: cells("   "),
  };
  const toSend = [ready(3, "Entrou"), ready(4, "Sem resposta")];
  const over = ready(5, "Além do plano");
  const plan: ImportPlan = {
    aliasedHeaders: [],
    categoryWarningRows: new Set(),
    duplicates: [],
    existing: [],
    ignoredHeaders: [],
    overLimit: [over],
    refused: [refused],
    room: 2,
    sources: new Map(
      [refused, ...toSend, over].map((row) => [row.rowNumber, row.source])
    ),
    toSend,
    total: 4,
  };
  const run = createImportRun(toSend);
  run.results.set(3, {
    productId: "0190f1a0-0000-7000-8000-000000000001",
    rowNumber: 3,
    status: "created",
  });
  return render(
    <ImportResultStep
      bodyRef={bodyRef}
      limitHelp={null}
      offline={null}
      onAnother={noop}
      onShowProducts={noop}
      plan={plan}
      run={run}
      sameDay
    />
  );
}

function tableRow(mark: string) {
  const line = screen.getByText(mark).closest("tr") as HTMLElement;
  const [number, name, reason] = within(line).getAllByRole("cell");
  return {
    icon: reason?.querySelector("svg")?.getAttribute("class") ?? "",
    name: name?.textContent,
    number: number?.textContent,
    reason: reason?.textContent,
  };
}

describe("ImportResultStep: cada linha que não entrou", () => {
  it.each([
    ["Erro", "2", "lucide-circle-alert"],
    ["Não confirmada", "4", "lucide-triangle-alert"],
    ["Não entrou", "5", "lucide-circle-minus"],
  ])(
    "%s: leva o número da linha do arquivo e o ícone da sua marca",
    (mark, number, icon) => {
      draw();
      const line = tableRow(mark);
      expect(line.number).toBe(number);
      expect(line.icon).toContain(icon);
    }
  );

  it("diz o motivo, e um nome só com espaços aparece como (vazio)", () => {
    draw();
    const line = tableRow("Erro");
    expect(line.reason).toContain("Preço inválido.");
    expect(line.name).toBe("(vazio)");
  });
});

describe("ImportResultStep: o resumo", () => {
  it("com um só produto, o ícone é o de ok", () => {
    draw();
    const status = screen.getByRole("status");
    expect(status.textContent).toContain("Importamos 1 produto.");
    expect(status.querySelector("svg")?.getAttribute("class")).toContain(
      "lucide-circle-check"
    );
  });

  it("o passo entrega o topo do corpo para receber o foco, com o resumo dentro", () => {
    const bodyRef = createRef<HTMLDivElement>();
    draw(bodyRef);
    bodyRef.current?.focus();
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement?.contains(screen.getByRole("status"))).toBe(
      true
    );
  });
});

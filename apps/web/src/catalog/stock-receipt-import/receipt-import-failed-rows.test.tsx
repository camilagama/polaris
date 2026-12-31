// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ReceiptImportBody } from "./receipt-import-body";
import type { ReceiptPlan } from "./receipt-import-model";
import { createReceiptRun, type ReceiptPlanRow } from "./receipt-send";
import type {
  ReceiptImportActions,
  ReceiptImportState,
} from "./use-receipt-import";

vi.mock("../../lib/current-organization", () => ({
  useCurrentOrganization: () => ({ organization: { role: "owner" } }),
}));

const unanswered: ReceiptPlanRow = {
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

const DOWNLOAD = /^Baixar /;
const REFUSED_LINE = /Fantasma.+2.+5,00/;
const HOW_TO_RESEND =
  /^Para enviar de novo, corrija o arquivo baixado aqui e envie só ele/;

/** The result of a run that stopped with its only sent row unanswered, plus the rows the preview refused. */
function renderResult(refusedRows: ReceiptPlan["refused"]) {
  const plan: ReceiptPlan = {
    ignoredHeaders: [],
    ready: [unanswered],
    refused: refusedRows,
    today: "2026-12-19",
    total: 1 + refusedRows.length,
  };
  const state: ReceiptImportState = {
    file: null,
    fileProblem: null,
    pace: null,
    plan,
    reading: false,
    run: createReceiptRun(plan.ready, plan.today, () => "import-id"),
    step: { kind: "result", limit: false },
  };
  return render(
    <ReceiptImportBody
      actions={{} as ReceiptImportActions}
      bodyRef={null}
      offline={null}
      onClose={vi.fn()}
      online
      onStop={vi.fn()}
      state={state}
      stopping={false}
      timeZone="America/Sao_Paulo"
    />
  );
}

const markIcon = (label: string) =>
  screen.getByText(label).querySelector("svg")?.getAttribute("class");

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the rows that did not enter, in the result of an entry by file", () => {
  it("marks a refused row as an error and a row with no answer as a warning", () => {
    renderResult([refused]);

    expect(markIcon("Erro")).toContain("lucide-circle-alert");
    expect(markIcon("Não confirmada")).toContain("lucide-triangle-alert");
  });

  it("tells how to send again the rows that did not enter", () => {
    renderResult([refused]);

    expect(screen.getByText(HOW_TO_RESEND)).toBeTruthy();
  });

  it("downloads only the rows that surely did not enter, ready to send again", async () => {
    const saved: { file?: Blob; name?: string } = {};
    vi.spyOn(URL, "createObjectURL").mockImplementation((file) => {
      saved.file = file as Blob;
      return "blob:linhas";
    });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement
    ) {
      saved.name = this.download;
    });
    renderResult([refused]);

    fireEvent.click(
      screen.getByRole("button", {
        name: "Baixar a linha para enviar de novo (CSV)",
      })
    );

    expect(saved.name).toBe("linhas-que-nao-entraram.csv");
    const csv = (await saved.file?.text()) ?? "";
    expect(csv).toContain("Nome");
    expect(csv).toMatch(REFUSED_LINE);
    expect(csv).not.toContain("Camiseta");
  });

  it("offers no file when the only row left may have entered", () => {
    renderResult([]);

    expect(screen.getByText("Não confirmada")).toBeTruthy();
    expect(screen.queryByRole("button", { name: DOWNLOAD })).toBeNull();
  });
});

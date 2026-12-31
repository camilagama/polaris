// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ReceiptImportBody } from "./receipt-import-body";
import {
  type ReceiptPlan,
  receiptFailedCsv,
  receiptFailedRows,
  receiptPreviewRows,
  receiptResultTexts,
} from "./receipt-import-model";
import { previewReceipts } from "./receipt-rows";
import { createReceiptRun, type ReceiptRun } from "./receipt-send";
import type {
  ReceiptImportActions,
  ReceiptImportState,
} from "./use-receipt-import";

vi.mock("../../lib/current-organization", () => ({
  useCurrentOrganization: () => ({ organization: { role: "owner" } }),
}));
vi.mock("../../lib/orpc", () => ({
  orpcClient: { inventory: { receiveStock: vi.fn() } },
}));

const TODAY = "2026-12-19";
const DOWNLOAD = /^Baixar /;
const HOW_TO_RESEND = /^Para enviar de novo/;
const RESEND =
  "Para enviar de novo, corrija o arquivo baixado aqui e envie só ele: o arquivo inteiro com uma linha mudada dá entrada de novo nas que já entraram.";

const entered = (line: number) =>
  `Linha repetida: a linha ${line}, do mesmo produto, já entrou. Se for outra compra, dê a entrada pelo Estoque`;
const unconfirmed = (line: number) =>
  `Linha repetida: o produto é o mesmo da linha ${line}, que não foi confirmada. Confira o saldo no Estoque antes de dar a entrada desta`;
const refusedToo = (line: number) =>
  `Linha repetida: o produto é o mesmo da linha ${line}, que também não entrou`;

const balances = ["Caneca", "Camiseta", "Boné"].map((productName, index) => {
  const suffix = String(index).padStart(12, "0");
  return {
    isDefaultVariant: true,
    movingAverageCost: "10.00",
    productId: `0199c2d0-0000-7000-8000-${suffix}`,
    productName,
    productStatus: "active" as const,
    quantity: 5,
    values: [],
    variantId: `0199c2d0-0000-7000-9000-${suffix}`,
    version: 1,
  };
});

function planOf(lines: readonly string[]): ReceiptPlan {
  const file = ["Nome;Quantidade;Custo de cada unidade", ...lines, ""];
  const preview = previewReceipts(
    new TextEncoder().encode(file.join("\n")),
    balances,
    TODAY
  );
  if (preview.kind !== "ok") {
    throw new Error(`the file was refused: ${preview.problem}`);
  }
  return {
    ignoredHeaders: preview.ignoredHeaders,
    ready: preview.ready.map((row) => ({
      ...row,
      commandId: `command-${row.rowNumber}`,
    })),
    refused: preview.refused,
    today: TODAY,
    total: preview.ready.length + preview.refused.length,
  };
}

type Answer = "received" | "repeated" | "refused";

/** A run whose answered rows are the ones given; the others have no answer. */
function runOf(plan: ReceiptPlan, answers: Record<number, Answer>): ReceiptRun {
  const run = createReceiptRun(plan.ready, plan.today, () => "import-id");
  for (const [line, status] of Object.entries(answers)) {
    const rowNumber = Number(line);
    run.results.set(rowNumber, { rowNumber, status });
  }
  run.nextIndex = run.results.size;
  return run;
}

function renderStep(plan: ReceiptPlan, run: ReceiptRun | null) {
  const state: ReceiptImportState = {
    file: null,
    fileProblem: null,
    pace: null,
    plan,
    reading: false,
    run,
    step: run ? { kind: "result", limit: false } : { kind: "preview" },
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

const rowOf = (plan: ReceiptPlan, run: ReceiptRun, rowNumber: number) =>
  receiptFailedRows(plan, run).find((row) => row.rowNumber === rowNumber);

const reasonOf = (plan: ReceiptPlan, run: ReceiptRun, rowNumber: number) =>
  rowOf(plan, run, rowNumber)?.reason;

const previewReasonOf = (plan: ReceiptPlan, rowNumber: number) =>
  receiptPreviewRows(plan).find((row) => row.rowNumber === rowNumber)?.reason;

const csvLines = (plan: ReceiptPlan, run: ReceiptRun) =>
  receiptFailedCsv(receiptFailedRows(plan, run)).trim().split("\r\n").slice(1);

/** Lines 2, 3 and 4 enter; line 7 is another row of the product of line 3. */
const fileWith = (lineSeven: string) => [
  "Caneca;1;1,00",
  "Camiseta;2;2,00",
  "Boné;1;1,00",
  "",
  "",
  lineSeven,
];

const OWN_ERRORS: [string, string][] = [
  ["an invalid quantity", "Camiseta;x;7,00"],
  ["an invalid cost", "Camiseta;7;abc"],
  ["a cell too many", "Camiseta;7;7,00;sobra"],
];

const OTHER_ROWS: [string, string][] = [
  ...OWN_ERRORS,
  ["no error of its own", "Camiseta;7;7,00"],
];

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("a refused row of the product of a row that was to enter", () => {
  it.each(OWN_ERRORS)(
    "with %s, is said as not confirmed and stays out of the file when the other row had no answer",
    (_, lineSeven) => {
      const plan = planOf(fileWith(lineSeven));
      const run = runOf(plan, { 2: "received" });

      expect(reasonOf(plan, run, 7)).toBe(unconfirmed(3));
      expect(csvLines(plan, run)).toEqual([]);
      expect(receiptResultTexts(plan, run).notEntered).toBe(
        "1 linha não entrou."
      );
    }
  );

  it.each(OTHER_ROWS)(
    "with %s, is said as entered and stays out of the file when the other row entered",
    (_, lineSeven) => {
      const plan = planOf(fileWith(lineSeven));

      for (const answer of ["received", "repeated"] as const) {
        const run = runOf(plan, { 2: answer, 3: answer, 4: answer });

        expect(reasonOf(plan, run, 7)).toBe(entered(3));
        expect(csvLines(plan, run)).toEqual([]);
        expect(receiptResultTexts(plan, run).resend).toBeNull();
        expect(receiptResultTexts(plan, run).notEntered).toBe(
          "1 linha não entrou."
        );
      }
    }
  );

  it.each<[string, Record<number, Answer>, string]>([
    ["entered", { 3: "received" }, entered(3)],
    ["had no answer", {}, unconfirmed(3)],
  ])(
    "follows the other row also when it comes before it and that row %s",
    (_, answers, reason) => {
      const plan = planOf(["Camiseta;x;7,00", "Camiseta;2;2,00"]);
      const run = runOf(plan, answers);

      expect(reasonOf(plan, run, 2)).toBe(reason);
      expect(csvLines(plan, run)).toEqual([]);
    }
  );

  it("is the same product however the name is written", () => {
    const plan = planOf(["Camiseta;2;2,00", "  CAMISETA ;x;7,00"]);
    const run = runOf(plan, { 2: "received" });

    expect(reasonOf(plan, run, 3)).toBe(entered(2));
    expect(csvLines(plan, run)).toEqual([]);
  });

  it.each(OWN_ERRORS)(
    "with %s, keeps its reason and goes in the file with the row the Polaris refused",
    (_, lineSeven) => {
      const plan = planOf(fileWith(lineSeven));
      const run = runOf(plan, { 2: "received", 3: "refused", 4: "received" });
      const ownReason = previewReasonOf(plan, 7);

      expect(reasonOf(plan, run, 7)).toBe(ownReason);
      expect(csvLines(plan, run)).toHaveLength(2);
      expect(csvLines(plan, run)[0]).toBe('Camiseta;2;"2,00"');
    }
  );

  it("says that the other one did not enter either only of the row with no error of its own", () => {
    const plan = planOf([
      "Camiseta;x;7,00",
      "Camiseta;2;2,00",
      "Camiseta;3;3,00",
    ]);
    const run = runOf(plan, { 3: "refused" });

    expect(reasonOf(plan, run, 2)).toBe(previewReasonOf(plan, 2));
    expect(reasonOf(plan, run, 4)).toBe(refusedToo(3));
    expect(csvLines(plan, run)).toHaveLength(3);
  });

  it.each([
    ["a product not found", ["Fantasma;x;1,00"]],
    ["no name", [";x;1,00"]],
    ["a product with no row to enter", ["Boné;x;1,00", "Boné;0;1,00"]],
  ])("leaves the row of %s as it was", (_, lines) => {
    const plan = planOf(["Camiseta;2;2,00", ...lines]);
    const run = runOf(plan, { 2: "received" });
    const rows = lines.map((__, index) => index + 3);

    for (const rowNumber of rows) {
      expect(reasonOf(plan, run, rowNumber)).toBe(
        previewReasonOf(plan, rowNumber)
      );
    }
    expect(csvLines(plan, run)).toHaveLength(lines.length);
  });

  it("leaves the preview with the reasons of the row and the same rows entering", () => {
    const plan = planOf(["Camiseta;x;7,00", "Camiseta;2;2,00"]);
    renderStep(plan, null);

    expect(previewReasonOf(plan, 2)).not.toContain("Linha repetida");
    expect(plan.ready.map((row) => row.rowNumber)).toEqual([3]);
    expect(screen.queryByText(entered(3))).toBeNull();
    expect(screen.queryByText(unconfirmed(3))).toBeNull();
  });
});

describe("how the result says to send again", () => {
  function captureDownload() {
    const saved: { file?: Blob } = {};
    vi.spyOn(URL, "createObjectURL").mockImplementation((file) => {
      saved.file = file as Blob;
      return "blob:linhas";
    });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {
      // happy-dom would try to follow the blob address
    });
    return saved;
  }

  it.each([
    ["Baixar a linha para enviar de novo (CSV)", ["Fantasma;1;1,00"]],
    [
      "Baixar as 2 linhas para enviar de novo (CSV)",
      ["Fantasma;1;1,00", "Outro;1;1,00"],
    ],
  ])(
    "offers “%s”, counting the lines of the file, not the rows that did not enter",
    async (label, notFound) => {
      const saved = captureDownload();
      const plan = planOf(["Camiseta;2;2,00", "Camiseta;x;7,00", ...notFound]);
      renderStep(plan, runOf(plan, { 2: "received" }));

      expect(screen.getByText(RESEND)).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: label }));

      const csv = (await saved.file?.text()) ?? "";
      expect(csv.trim().split("\r\n").slice(1)).toHaveLength(notFound.length);
      expect(csv).not.toContain("Camiseta");
    }
  );

  it("writes a thousand lines with the separator", () => {
    const plan = planOf(["Camiseta;2;2,00", "Fantasma;1;1,00"]);
    const [notFound] = plan.refused;
    if (notFound === undefined) {
      throw new Error("no refused row");
    }
    const many = Array.from({ length: 1250 }, (_, index) => ({
      ...notFound,
      rowNumber: index + 3,
    }));
    renderStep({ ...plan, refused: many }, runOf(plan, { 2: "received" }));

    expect(
      screen.getByRole("button", {
        name: "Baixar as 1.250 linhas para enviar de novo (CSV)",
      })
    ).toBeTruthy();
  });

  it("says nothing about sending again and offers no file when no line goes in it", () => {
    const plan = planOf(["Camiseta;2;2,00", "Camiseta;x;7,00"]);
    renderStep(plan, runOf(plan, { 2: "received" }));

    expect(screen.getByText(entered(2))).toBeTruthy();
    expect(screen.getByText("1 linha não entrou.")).toBeTruthy();
    expect(screen.queryByText(HOW_TO_RESEND)).toBeNull();
    expect(screen.queryByRole("button", { name: DOWNLOAD })).toBeNull();
  });
});

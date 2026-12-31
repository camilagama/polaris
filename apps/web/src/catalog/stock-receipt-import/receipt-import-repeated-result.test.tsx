// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ReceiptImportBody } from "./receipt-import-body";
import {
  type ReceiptPlan,
  receiptFailedCsv,
  receiptFailedRows,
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
const ONLY_THAT_ONE = /só aquela entra/;
const REGISTERED =
  "Se você cadastrou um produto já com o estoque, apague a linha dele do arquivo antes de enviar.";

const ENTERED =
  "Linha repetida: a linha 3, do mesmo produto, já entrou. Se for outra compra, dê a entrada pelo Estoque";
const REFUSED =
  "Linha repetida: o produto é o mesmo da linha 3, que também não entrou";
const UNCONFIRMED =
  "Linha repetida: o produto é o mesmo da linha 3, que não foi confirmada. Confira o saldo no Estoque antes de dar a entrada desta";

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

/** Lines 2, 3 and 4 enter; line 7 repeats line 3. */
const REPEATED_FILE = [
  "Caneca;1;1,00",
  "Camiseta;2;2,00",
  "Boné;1;1,00",
  "",
  "",
  "Camiseta;7;7,00",
];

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
function runOf(
  plan: ReceiptPlan,
  answers: Record<number, Answer>,
  skipped: number[] = []
): ReceiptRun {
  const run = createReceiptRun(plan.ready, plan.today, () => "import-id");
  for (const [line, status] of Object.entries(answers)) {
    const rowNumber = Number(line);
    run.results.set(rowNumber, { rowNumber, status });
  }
  for (const rowNumber of skipped) {
    run.skipped.add(rowNumber);
  }
  run.nextIndex = run.results.size + run.skipped.size;
  return run;
}

function stateOf(
  plan: ReceiptPlan,
  run: ReceiptRun | null
): ReceiptImportState {
  return {
    file: null,
    fileProblem: null,
    pace: null,
    plan,
    reading: false,
    run,
    step: run ? { kind: "result", limit: false } : { kind: "preview" },
  };
}

function renderStep(plan: ReceiptPlan, run: ReceiptRun | null) {
  return render(
    <ReceiptImportBody
      actions={{} as ReceiptImportActions}
      bodyRef={null}
      offline={null}
      onClose={vi.fn()}
      online
      onStop={vi.fn()}
      state={stateOf(plan, run)}
      stopping={false}
      timeZone="America/Sao_Paulo"
    />
  );
}

const reasonOf = (plan: ReceiptPlan, run: ReceiptRun, rowNumber: number) =>
  receiptFailedRows(plan, run).find((row) => row.rowNumber === rowNumber)
    ?.reason;

const csvLines = (plan: ReceiptPlan, run: ReceiptRun) =>
  receiptFailedCsv(receiptFailedRows(plan, run)).trim().split("\r\n").slice(1);

afterEach(cleanup);

describe("the result of a repeated row says what happened to the row it repeats", () => {
  it("says that the other one did not enter either when the server refused it, and sends both again", () => {
    const plan = planOf(REPEATED_FILE);
    const run = runOf(plan, { 2: "received", 3: "refused", 4: "received" });

    expect(reasonOf(plan, run, 7)).toBe(REFUSED);
    expect(csvLines(plan, run)).toEqual([
      'Camiseta;2;"2,00"',
      'Camiseta;7;"7,00"',
    ]);
    expect(receiptResultTexts(plan, run).resend).not.toBeNull();
  });

  it.each<[string, Record<number, Answer>, number[]]>([
    ["had no answer and was skipped", { 2: "received", 4: "received" }, [3]],
    ["was on its way when the entry stopped", { 2: "received" }, []],
    ["was never sent", {}, []],
  ])(
    "keeps the repeated row out of the file when the other one %s",
    (_, answers, skipped) => {
      const plan = planOf(REPEATED_FILE);
      const run = runOf(plan, answers, skipped);

      expect(reasonOf(plan, run, 7)).toBe(UNCONFIRMED);
      expect(csvLines(plan, run)).toEqual([]);
      expect(receiptResultTexts(plan, run).notEntered).toBe(
        "1 linha não entrou."
      );
    }
  );

  it.each<[string, Answer]>([
    ["entered now", "received"],
    ["had entered earlier the same day", "repeated"],
  ])(
    "keeps the repeated row out of the file when the other one %s",
    (_, answer) => {
      const plan = planOf(REPEATED_FILE);
      const run = runOf(plan, { 2: answer, 3: answer, 4: answer });

      expect(reasonOf(plan, run, 7)).toBe(ENTERED);
      expect(csvLines(plan, run)).toEqual([]);
      expect(receiptResultTexts(plan, run).resend).toBeNull();
    }
  );

  it("follows the row of each product, not another one", () => {
    const plan = planOf([
      "Caneca;1;1,00",
      "Camiseta;2;2,00",
      "Caneca;3;3,00",
      "Camiseta;4;4,00",
    ]);
    const run = runOf(plan, { 2: "refused" });

    expect(reasonOf(plan, run, 4)).toBe(
      "Linha repetida: o produto é o mesmo da linha 2, que também não entrou"
    );
    expect(reasonOf(plan, run, 5)).toBe(UNCONFIRMED);
    expect(csvLines(plan, run)).toEqual(['Caneca;1;"1,00"', 'Caneca;3;"3,00"']);
  });

  it("no longer says in the result that only that one enters, as the preview still does", () => {
    const plan = planOf(REPEATED_FILE);

    renderStep(plan, null);
    expect(screen.getByText(ONLY_THAT_ONE)).toBeTruthy();
    cleanup();

    renderStep(
      plan,
      runOf(plan, { 2: "received", 3: "received", 4: "received" })
    );
    expect(screen.getByText(ENTERED)).toBeTruthy();
    expect(screen.queryByText(ONLY_THAT_ONE)).toBeNull();
  });
});

describe("what the result offers depends on what goes in the file", () => {
  it("offers neither the resend text nor the file when the file would be empty", () => {
    const plan = planOf(REPEATED_FILE);

    renderStep(plan, runOf(plan, { 2: "received" }));

    expect(screen.getByText(UNCONFIRMED)).toBeTruthy();
    expect(screen.getByText("1 linha não entrou.")).toBeTruthy();
    expect(screen.queryByText(HOW_TO_RESEND)).toBeNull();
    expect(screen.queryByRole("button", { name: DOWNLOAD })).toBeNull();
  });

  it("warns about a product registered with its stock right below the resend text", () => {
    const plan = planOf(["Fantasma;1;1,00", "Caneca;1;1,00"]);

    renderStep(plan, runOf(plan, { 3: "received" }));

    expect(
      screen.getByText(HOW_TO_RESEND).nextElementSibling?.textContent
    ).toBe(REGISTERED);
  });

  it("does not warn about a registered product without a product not found", () => {
    const plan = planOf(REPEATED_FILE);

    renderStep(plan, runOf(plan, { 2: "received", 3: "refused" }));

    expect(screen.getByText(HOW_TO_RESEND)).toBeTruthy();
    expect(screen.queryByText(REGISTERED)).toBeNull();
  });
});

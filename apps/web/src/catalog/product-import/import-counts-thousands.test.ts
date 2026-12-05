import { describe, expect, it } from "vitest";
import type { ImportRun } from "../product-import-send";
import {
  enteredAndLeft,
  failedCsvLabel,
  type ImportPlan,
  importButtonLabel,
  importDurationText,
  noCategoryText,
  overLimitText,
  pauseText,
  previewCounts,
  progressTitle,
  progressValueText,
  resultTexts,
} from "./import-model";

const many = (length: number) =>
  Array.from({ length }, (_, index) => ({ rowNumber: index + 2 }));

function planOf(sizes: {
  categoryWarnings?: number;
  duplicates?: number;
  existing?: number;
  overLimit?: number;
  refused?: number;
  room?: number | null;
  toSend?: number;
  total?: number;
}): ImportPlan {
  return {
    aliasedHeaders: [],
    categoryWarningRows: new Set(
      many(sizes.categoryWarnings ?? 0).map((r) => r.rowNumber)
    ),
    duplicates: many(sizes.duplicates ?? 0),
    existing: many(sizes.existing ?? 0),
    ignoredHeaders: [],
    overLimit: many(sizes.overLimit ?? 0),
    refused: many(sizes.refused ?? 0),
    room: sizes.room ?? null,
    sources: new Map(),
    toSend: many(sizes.toSend ?? 0),
    total: sizes.total ?? 0,
  } as unknown as ImportPlan;
}

function runOf(rows: number, status: "created" | "invalid" | null): ImportRun {
  const list = many(rows);
  return {
    importId: "run",
    lastSentAt: null,
    nextIndex: 0,
    regime: {},
    results: new Map(
      status === null
        ? []
        : list.map((row) => [row.rowNumber, { status }] as const)
    ),
    rows: list,
    skipped: new Set<number>(),
  } as unknown as ImportRun;
}

describe("the counts of Importar planilha with the thousands dot", () => {
  it("writes the three counts of the preview with the dot from 1.000 up", () => {
    expect(previewCounts(planOf({ toSend: 1250, total: 1250 }))).toEqual([
      "1.250 linhas no arquivo",
      "1.250 vão entrar",
    ]);
    expect(previewCounts(planOf({ toSend: 999, total: 999 }))).toEqual([
      "999 linhas no arquivo",
      "999 vão entrar",
    ]);
  });

  it("writes the lines that already exist, the errors and the ones past the limit with the dot", () => {
    expect(
      previewCounts(
        planOf({
          duplicates: 250,
          existing: 1250,
          overLimit: 1250,
          refused: 1000,
          toSend: 1,
          total: 1250,
        })
      )
    ).toEqual([
      "1.250 linhas no arquivo",
      "1 vai entrar",
      "1.250 já existem (ficam como estão)",
      "1.250 com erro (não entram)",
      "1.250 além do limite do plano (ficam de fora)",
    ]);
    expect(
      previewCounts(planOf({ existing: 999, overLimit: 999, total: 999 }))
    ).toEqual([
      "999 linhas no arquivo",
      "0 vão entrar",
      "999 já existem (ficam como estão)",
      "999 além do limite do plano (ficam de fora)",
    ]);
  });

  it("writes the products that enter with no category with the dot", () => {
    expect(noCategoryText(planOf({ categoryWarnings: 1250 }))).toBe(
      "1.250 produtos entram sem categoria (a categoria do arquivo não existe na loja)."
    );
    expect(noCategoryText(planOf({ categoryWarnings: 999 }))).toBe(
      "999 produtos entram sem categoria (a categoria do arquivo não existe na loja)."
    );
  });

  it("writes the room of the plan and the rows left out with the dot", () => {
    expect(overLimitText(planOf({ overLimit: 1250, room: 1250 }))).toBe(
      "Cabem 1.250 no seu plano. Entram as 1.250 primeiras; 1.250 ficam de fora."
    );
    expect(overLimitText(planOf({ overLimit: 999, room: 999 }))).toBe(
      "Cabem 999 no seu plano. Entram as 999 primeiras; 999 ficam de fora."
    );
  });

  it("writes the button, the title and the progress of the run with the dot", () => {
    expect(importButtonLabel(1250)).toBe("Importar 1.250 produtos");
    expect(importButtonLabel(999)).toBe("Importar 999 produtos");
    expect(progressTitle(1250)).toBe("Importando 1.250 produtos…");
    expect(progressTitle(999)).toBe("Importando 999 produtos…");
    expect(progressValueText(1000, 1250)).toBe("1.000 de 1.250 produtos");
    expect(progressValueText(999, 999)).toBe("999 de 999 produtos");
  });

  it("keeps the singular without the dot logic getting in the way", () => {
    expect(importButtonLabel(1)).toBe("Importar 1 produto");
    expect(progressTitle(1)).toBe("Importando 1 produto…");
    expect(progressValueText(1, 1)).toBe("1 de 1 produto");
    expect(enteredAndLeft(1, 1)).toBe("1 produto entrou; 1 falta.");
  });

  it("writes what entered and what is left with the dot, each one apart", () => {
    expect(enteredAndLeft(1250, 2000)).toBe(
      "1.250 produtos entraram; 2.000 faltam."
    );
    expect(enteredAndLeft(2000, 1250)).toBe(
      "2.000 produtos entraram; 1.250 faltam."
    );
    expect(enteredAndLeft(999, 999)).toBe("999 produtos entraram; 999 faltam.");
    expect(pauseText({ kind: "offline" }, 1250, 1000)).toBe(
      "Sem conexão. 1.250 produtos entraram; 1.000 faltam."
    );
  });

  it("writes the number of products in the time of the import with the dot", () => {
    expect(
      importDurationText(1250).startsWith("Importar 1.250 produtos leva ")
    ).toBe(true);
    expect(
      importDurationText(999).startsWith("Importar 999 produtos leva ")
    ).toBe(true);
    expect(importDurationText(1).startsWith("Importar 1 produto leva ")).toBe(
      true
    );
  });

  it("writes the rows of the CSV of what failed with the dot", () => {
    const failed = (count: number, kind: "error" | "unconfirmed") =>
      Array.from({ length: count }, () => ({ kind }));
    expect(failedCsvLabel(failed(1250, "error"))).toBe(
      "Baixar as 1.250 linhas que falharam (CSV)"
    );
    expect(failedCsvLabel(failed(1250, "unconfirmed"))).toBe(
      "Baixar as 1.250 linhas para conferir (CSV)"
    );
    expect(failedCsvLabel(failed(999, "error"))).toBe(
      "Baixar as 999 linhas que falharam (CSV)"
    );
  });

  it("writes the title of the result with the dot, and the singular without it", () => {
    expect(resultTexts(planOf({}), runOf(1250, "created")).title).toBe(
      "Importamos 1.250 produtos."
    );
    expect(resultTexts(planOf({}), runOf(999, "created")).title).toBe(
      "Importamos 999 produtos."
    );
    expect(resultTexts(planOf({}), runOf(1, "created")).title).toBe(
      "Importamos 1 produto."
    );
  });

  it("writes the rows not confirmed with the dot", () => {
    expect(resultTexts(planOf({}), runOf(1250, null)).unconfirmed).toBe(
      "1.250 linhas não foram confirmadas: confira na lista de produtos antes de enviar de novo."
    );
    expect(resultTexts(planOf({}), runOf(999, null)).unconfirmed).toBe(
      "999 linhas não foram confirmadas: confira na lista de produtos antes de enviar de novo."
    );
  });

  it("writes the rows that did not enter, and the ones the limit left out, with the dot", () => {
    expect(resultTexts(planOf({ refused: 1250 }), null).notEntered).toBe(
      "1.250 linhas não entraram."
    );
    expect(
      resultTexts(planOf({ overLimit: 1250, refused: 1250 }), null).notEntered
    ).toBe("2.500 linhas não entraram, 1.250 delas pelo limite do plano.");
    expect(resultTexts(planOf({ refused: 999 }), null).notEntered).toBe(
      "999 linhas não entraram."
    );
  });

  it("writes the rows that were already in the store with the dot", () => {
    expect(resultTexts(planOf({ existing: 1250 }), null).existing).toBe(
      "1.250 já estavam na loja e ficaram como estavam."
    );
    expect(resultTexts(planOf({ existing: 999 }), null).existing).toBe(
      "999 já estavam na loja e ficaram como estavam."
    );
  });
});

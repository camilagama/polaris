// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { PeriodQuality } from "./dashboard-model";
import { QualityBanner } from "./quality-banner";

const complete: PeriodQuality = {
  anticipationFeesUnknown: 0,
  itemLines: 25,
  itemLinesWithUnknownCost: 0,
  level: "complete",
  linkedExpenses: 0,
  missing: [],
  operatingExpenses: 3,
  processingFeesUnknown: 0,
  salesCount: 25,
};

afterEach(cleanup);

describe("a linha dos dados completos", () => {
  it("é anunciada como estado ao leitor de tela", () => {
    render(<QualityBanner quality={complete} />);
    expect(screen.getByRole("status").textContent).toContain(
      "Dados completos para este período."
    );
  });

  it("num período só com despesas, diz que não houve venda", () => {
    render(
      <QualityBanner quality={{ ...complete, itemLines: 0, salesCount: 0 }} />
    );
    expect(screen.getByRole("status").textContent).toContain(
      "Sem vendas neste período: só as despesas entraram no resultado."
    );
  });
});

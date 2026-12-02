import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { SaleSummary } from "./sale-form-model";

vi.mock("@/lib/hidden-values", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/hidden-values")>()),
  useHiddenValues: () => [false, () => undefined],
}));

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

const { SubmitBar } = await import("./sale-summary-panel");
const { idleSubmission } = await import("./sale-form-model");

const SUMMARY: SaleSummary = {
  lines: [],
  rows: [
    {
      key: "total-due",
      label: "Total devido",
      tone: "total",
      value: "R$ 10,00",
    },
  ],
  totalDue: "R$ 10,00",
};

const TOTAL_LABEL = /<span class="([^"]*)">Total devido<\/span>/;

describe("o nome do total da barra de envio", () => {
  const bar = () =>
    renderToStaticMarkup(
      <SubmitBar
        balance={null}
        offline={false}
        submission={idleSubmission}
        summary={SUMMARY}
      />
    );

  it("escreve 'Total devido' a 13 px, em peso 500 e apagado, como o recibo", () => {
    const classes = bar().match(TOTAL_LABEL)?.[1]?.split(" ");
    expect(classes).toEqual(
      expect.arrayContaining([
        "font-medium",
        "text-muted-foreground",
        "text-support",
      ])
    );
  });

  it("não deixa o nome do total em text-xs", () => {
    const classes = bar().match(TOTAL_LABEL)?.[1]?.split(" ");
    expect(classes).toBeDefined();
    expect(classes).not.toContain("text-xs");
  });

  it("escreve o nome acima do valor do total", () => {
    const markup = bar();
    expect(markup.indexOf("Total devido")).toBeGreaterThan(-1);
    expect(markup.indexOf("Total devido")).toBeLessThan(
      markup.indexOf("data-money-number")
    );
  });
});

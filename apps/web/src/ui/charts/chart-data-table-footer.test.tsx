import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

/** The line that closes the table of numbers, and the layout of a shown table that fits a phone side by side. */

const hiddenValues = vi.hoisted(() => ({ hidden: false }));

vi.mock("@/lib/hidden-values", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/hidden-values")>()),
  useHiddenValues: () => [hiddenValues.hidden, () => undefined],
}));

const { ChartDataTable } = await import("./chart-data-table");

const COLUMNS = [
  { header: "Dia" },
  { header: "Vendas líquidas", numeric: true },
  { header: "Vendas", numeric: true },
] as const;
const FOOTER = "Depois de hoje: despesas R$ 120,00";
const FOOT = /<tfoot>[\s\S]*<\/tfoot>/;
const SPAN = /colSpan="(\d+)"/i;

const render = () =>
  renderToStaticMarkup(
    <ChartDataTable
      caption="Vendas por dia."
      columns={COLUMNS}
      footer={FOOTER}
      id="numbers"
      rows={[{ cells: ["23/10/2026", "R$ 320,10", "4"], key: "a" }]}
      visible
    />
  );

beforeEach(() => {
  hiddenValues.hidden = false;
});

describe("ChartDataTable footer", () => {
  it("runs across every column", () => {
    const foot = FOOT.exec(render())?.[0] ?? "";
    expect(SPAN.exec(foot)?.[1]).toBe("3");
  });

  it("hides its amount with the rest of the table", () => {
    hiddenValues.hidden = true;
    const foot = FOOT.exec(render())?.[0] ?? "";
    expect(foot).toContain("Depois de hoje: despesas");
    expect(foot).toContain("valor escondido");
    expect(foot).not.toContain("120,00");
  });
});

describe("a shown table of three columns (the map of the weeks that did not open)", () => {
  it("stays a table side by side, its rows not turned into cards", () => {
    expect(render()).not.toContain("@max-3xl:");
  });
});

import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { chartPoints } from "./chart-data";

/**
 * What the reading line, the keyboard control and the tooltip say of a value that is zero, below zero, unknown or
 * hidden.
 */

const hiddenValues = vi.hoisted(() => ({ hidden: false }));

vi.mock("@/lib/hidden-values", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/hidden-values")>()),
  useHiddenValues: () => [hiddenValues.hidden, () => undefined],
}));

const { Reading, spokenValue, TooltipLines } = await import("./chart-text");

beforeEach(() => {
  hiddenValues.hidden = false;
});

const money = (value: number) => `R$ ${value},00`;
const COSTS = { legend: "Custos", name: "Custos" };
const UNKNOWN_COSTS = {
  ...COSTS,
  unknown: { legend: "dia sem custo", text: "sem custo informado" },
};

/** The day read: its sales and, when given, its cost (`null` when nobody knows it). */
const day = (sales: number, cost?: number | null) =>
  chartPoints(
    [{ label: "23/10", value: sales }],
    cost === undefined ? undefined : [{ label: "23/10", value: cost }]
  )[0];

/** The text of a piece of markup, a space where each tag was. */
function text(markup: string) {
  let out = "";
  let inTag = false;
  for (const char of markup) {
    if (char === "<") {
      inTag = true;
      out += " ";
    } else if (char === ">") {
      inTag = false;
    } else if (!inTag) {
      out += char;
    }
  }
  return out.split(" ").filter(Boolean).join(" ");
}

const reading = (point: ReturnType<typeof day>, secondary?: typeof COSTS) =>
  renderToStaticMarkup(
    <Reading
      formatValue={money}
      name="Vendas"
      note={null}
      point={point}
      secondary={secondary}
    />
  );

const tooltip = (
  point: ReturnType<typeof day>,
  secondary?: typeof COSTS,
  note: string | null = null
) =>
  renderToStaticMarkup(
    <TooltipLines
      color="var(--chart-5)"
      formatValue={money}
      name="Vendas"
      note={note}
      point={point}
      secondary={secondary}
      secondaryColor="var(--chart-3)"
    />
  );

const ROW = /data-chart-tooltip-row=""/g;
const DOT = /background-color:([^";]+)/g;

describe("a cost of zero is a value, not an unknown one", () => {
  it("is read as an amount", () => {
    expect(text(reading(day(90, 0), UNKNOWN_COSTS))).toBe(
      "23/10 · Vendas R$ 90,00 · Custos R$ 0,00"
    );
  });

  it("keeps its line in the tooltip", () => {
    const markup = tooltip(day(90, 0), COSTS);
    expect(markup.match(ROW)).toHaveLength(2);
    expect(text(markup)).toBe("Vendas R$ 90,00 Custos R$ 0,00");
  });
});

describe("sales below zero keep their sign, though the chart draws them on the floor", () => {
  it("in the reading line, alone and beside the costs", () => {
    expect(text(reading(day(-40)))).toBe("23/10 R$ -40,00");
    expect(text(reading(day(-40, 10), COSTS))).toBe(
      "23/10 · Vendas R$ -40,00 · Custos R$ 10,00"
    );
  });

  it("in what the keyboard control says", () => {
    expect(
      spokenValue({
        formatValue: money,
        name: "Vendas",
        note: null,
        point: day(-40),
        secondary: undefined,
      })
    ).toBe("23/10: R$ -40,00");
  });

  it("in the tooltip", () => {
    expect(text(tooltip(day(-40)))).toBe("Vendas R$ -40,00");
  });
});

describe("the tooltip with a second series", () => {
  it("names each line, with the dot of its own color", () => {
    const markup = tooltip(day(90, 30), COSTS);
    expect(text(markup)).toBe("Vendas R$ 90,00 Custos R$ 30,00");
    expect([...markup.matchAll(DOT)].map((match) => match[1])).toEqual([
      "var(--chart-5)",
      "var(--chart-3)",
    ]);
  });

  it("says an unknown cost in words, never as R$ 0,00", () => {
    expect(text(tooltip(day(90, null), UNKNOWN_COSTS))).toBe(
      "Vendas R$ 90,00 Custos sem custo informado"
    );
  });

  it("adds the note of the day under the lines", () => {
    expect(text(tooltip(day(90, 30), COSTS, "melhor dia"))).toBe(
      "Vendas R$ 90,00 Custos R$ 30,00 melhor dia"
    );
  });
});

describe("hidden amounts in the reading line", () => {
  it("are said hidden to a screen reader, the sales and the costs alike", () => {
    hiddenValues.hidden = true;
    const markup = reading(day(90, 30), COSTS);
    expect(markup.match(/>valor escondido</g)).toHaveLength(2);
    expect(text(markup)).not.toContain("30,00");
    expect(text(markup)).not.toContain("90,00");
  });
});

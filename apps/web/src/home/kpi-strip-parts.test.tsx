import { describe, expect, it, vi } from "vitest";
import type { KpiReading } from "./home-kpis";
import { kpiStripParts } from "./kpi-strip-parts";

const reading: KpiReading = {
  count: "3 vendas",
  date: "",
  delta: null,
  help: "",
  value: "1926.30",
};

function parts(overrides: { index?: number | null; hidden?: boolean } = {}) {
  const clear = vi.fn();
  const onIndex = vi.fn();
  const built = kpiStripParts({
    clear,
    hidden: overrides.hidden ?? false,
    index: overrides.index ?? null,
    last: 9,
    onIndex,
    still: true,
    until: "Até 17/10",
  });
  return { ...built, clear, onIndex };
}

describe("kpiStripParts", () => {
  describe("range", () => {
    it("rests on the last day when no day is read", () => {
      const { range, clear, onIndex } = parts({ index: null });
      const control = range(reading, "Vendas por dia");
      expect(control.max).toBe(9);
      expect(control.value).toBe(9);
      expect(control.label).toBe("Vendas por dia");
      expect(control.onBlur).toBe(clear);
      expect(control.onChange).toBe(onIndex);
    });

    it("follows the day read, even the first one", () => {
      expect(parts({ index: 4 }).range(reading, "x").value).toBe(4);
      expect(parts({ index: 0 }).range(reading, "x").value).toBe(0);
    });

    it("says the reading in the words of spoken", () => {
      const text = parts().range(reading, "x").valueText;
      expect(text.startsWith("Até 17/10: ")).toBe(true);
      expect(text).toContain("1.926,30");
    });

    it("hides the amount when asked", () => {
      const text = parts({ hidden: true }).range(reading, "x").valueText;
      expect(text).toBe("Até 17/10: valor escondido");
    });

    it("says there is no value and no sale when the reading has none", () => {
      const quiet = { ...reading, count: "Sem vendas", value: null };
      expect(parts().range(quiet, "x").valueText).toBe(
        "Até 17/10: sem valor. Sem vendas"
      );
    });
  });

  describe("spark", () => {
    it("hands the color, the domain and the read to the sparkline", () => {
      const { spark, onIndex } = parts({ index: 2 });
      const element = spark([1, 2, 3], "var(--chart-ticket)", "range");
      expect(element.props).toMatchObject({
        color: "var(--chart-ticket)",
        domain: "range",
        height: 36,
        onRead: onIndex,
        readIndex: 2,
        still: true,
        values: [1, 2, 3],
      });
    });
  });

  describe("resultSpark", () => {
    it("is red with the domain of the range when a value is below zero", () => {
      const element = parts().resultSpark([-5, 3, 8], true);
      expect(element.props.color).toBe("var(--destructive)");
      expect(element.props.domain).toBe("range");
    });

    it("is the result color from zero when nothing is negative", () => {
      const element = parts().resultSpark([0, 3, 8], false);
      expect(element.props.color).toBe("var(--chart-result)");
      expect(element.props.domain).toBe("zero");
    });

    it("takes the color from the sign of the result and the domain from the values", () => {
      const element = parts().resultSpark([4, 3, -1], false);
      expect(element.props.color).toBe("var(--chart-result)");
      expect(element.props.domain).toBe("range");
    });
  });
});

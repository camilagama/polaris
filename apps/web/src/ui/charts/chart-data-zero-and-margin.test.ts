import { describe, expect, it } from "vitest";
import { chartPoints, LEFT_MARGIN_MIN, yAxisMargin } from "./chart-data";

describe("chartPoints com zero na segunda série", () => {
  it("um dia de custo zero é um valor conhecido, não um buraco", () => {
    const [point] = chartPoints(
      [{ label: "18/10", value: 5 }],
      [{ label: "18/10", value: 0 }]
    );
    expect(point).toMatchObject({ drawnSecondary: 0, rawSecondary: 0 });
  });
});

describe("a margem esquerda", () => {
  it("fica em 44 px com o eixo sem texto, como com os valores escondidos", () => {
    expect(Math.max(LEFT_MARGIN_MIN, yAxisMargin(""))).toBe(44);
  });
});

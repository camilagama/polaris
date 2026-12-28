// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { LowerBlocks } from "./home-lower-blocks";

/** Which cards under the KPI cards keep their height when the connection goes and there is no copy. */

const NAMES = {
  chart: "Vendas por dia",
  goal: "Meta",
  ranking: "Mais vendidos",
  rhythm: "Ritmo de vendas",
} as const;

type Heights = Record<keyof typeof NAMES, number>;

const WITH_FIGURES: Heights = {
  chart: 400,
  goal: 200,
  ranking: 380,
  rhythm: 300,
};
const WITHOUT_FIGURES: Heights = {
  chart: 90,
  goal: 80,
  ranking: 70,
  rhythm: 60,
};

let original: PropertyDescriptor | undefined;

beforeEach(() => {
  original = Object.getOwnPropertyDescriptor(
    HTMLElement.prototype,
    "offsetHeight"
  );
  // happy-dom has no layout: a box is as tall as the card inside it says
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
    configurable: true,
    get(this: HTMLElement) {
      return Number(
        this.querySelector("[data-height]")?.getAttribute("data-height") ?? 0
      );
    },
  });
});

afterEach(() => {
  cleanup();
  if (original) {
    Object.defineProperty(HTMLElement.prototype, "offsetHeight", original);
  } else {
    Reflect.deleteProperty(HTMLElement.prototype, "offsetHeight");
  }
});

const card = (key: keyof typeof NAMES, heights: Heights) => (
  <section aria-label={NAMES[key]} data-height={heights[key]} />
);

const blocks = (heights: Heights, keep: boolean, measure: boolean) => (
  <LowerBlocks
    chart={card("chart", heights)}
    goal={card("goal", heights)}
    keep={keep}
    measure={measure}
    ranking={card("ranking", heights)}
    rhythm={card("rhythm", heights)}
  />
);

/** The least height of the box that holds the card: "" when the box keeps none. */
const kept = (key: keyof typeof NAMES) =>
  screen.getByRole("region", { name: NAMES[key] }).parentElement?.style
    .minHeight;

describe("os blocos sob os cartões do Início: a altura guardada sem conexão e sem cópia", () => {
  it("o gráfico e o ranking ficam com a altura que tinham com os números", () => {
    const { rerender } = render(blocks(WITH_FIGURES, false, true));
    expect(kept("chart")).toBe("");

    rerender(blocks(WITHOUT_FIGURES, true, false));

    expect(kept("chart")).toBe("400px");
    expect(kept("ranking")).toBe("380px");
  });

  it("um desenho sem os números no meio do caminho não troca a altura guardada", () => {
    const { rerender } = render(blocks(WITH_FIGURES, false, true));
    rerender(blocks(WITHOUT_FIGURES, false, false));

    rerender(blocks(WITHOUT_FIGURES, true, false));

    expect(kept("chart")).toBe("400px");
    expect(kept("ranking")).toBe("380px");
  });

  it("a Meta e o Ritmo não guardam altura", () => {
    const { rerender } = render(blocks(WITH_FIGURES, false, true));

    rerender(blocks(WITHOUT_FIGURES, true, false));

    expect(kept("goal")).toBe("");
    expect(kept("rhythm")).toBe("");
  });
});

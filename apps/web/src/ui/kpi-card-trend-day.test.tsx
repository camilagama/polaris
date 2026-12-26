// @vitest-environment happy-dom
import { act, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { decimalCommaPullEm } from "./figure";
import {
  DeltaChip,
  HeroPercent,
  HeroValue,
  type KpiDelta,
  KpiTile,
  PERCENT_SIGN_EM,
} from "./kpi-card";
import { MONO_ADVANCE_EM } from "./money";

const FIT_IN_CQW = /min\(var\(--text-value-lg\), ([\d.]+)cqw\)/;

const mounted: (() => void)[] = [];

function mount(element: ReactElement) {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  act(() => root.render(element));
  mounted.push(() => {
    act(() => root.unmount());
    container.remove();
  });
  return {
    container,
    rerender: (next: ReactElement) => act(() => root.render(next)),
  };
}

function unmountAll() {
  for (const unmount of mounted.splice(0)) {
    unmount();
  }
}

afterEach(unmountAll);

function chip(trend: KpiDelta["trend"], text: string): HTMLElement {
  const { container } = mount(
    <DeltaChip delta={{ money: false, spoken: text, text, trend }} />
  );
  const drawn = container.querySelector<HTMLElement>("[data-kpi-delta]");
  if (!drawn) {
    throw new Error("sem chip");
  }
  return drawn;
}

const arrowOf = (drawn: HTMLElement) => {
  const arrow = drawn.querySelector("svg");
  if (!arrow) {
    return null;
  }
  return arrow.classList.contains("lucide-arrow-up") ? "up" : "down";
};

describe("o sinal da mudança no cartão", () => {
  it("a seta aponta para cima na alta e para baixo na queda", () => {
    expect(arrowOf(chip("up", "+12,0%"))).toBe("up");
    expect(arrowOf(chip("down", "-12,0%"))).toBe("down");
  });

  it("sem mudança e sem período nomeado, não há seta", () => {
    expect(arrowOf(chip("flat", "0,0%"))).toBeNull();
  });

  it("sem mudança tem o tom neutro da queda, não o da alta", () => {
    const flat = chip("flat", "0,0%").className;
    const down = chip("down", "-12,0%").className;
    const up = chip("up", "+12,0%").className;
    expect(up).not.toBe(down);
    expect(flat).toBe(down);
  });
});

describe("o dia lido no cartão", () => {
  const tile = (date?: string) => (
    <KpiTile
      chip={<span>+12,0%</span>}
      date={date}
      entity="sales"
      id="kpi"
      title="Vendas"
      value={<HeroValue amount="129.90" />}
    />
  );

  it("a data toma o lugar do chip, que volta quando a leitura acaba", () => {
    const { container, rerender } = mount(tile());
    expect(container.textContent).toContain("+12,0%");
    rerender(tile("Até 17/10"));
    expect(container.textContent).toContain("Até 17/10");
    expect(container.textContent).not.toContain("+12,0%");
    rerender(tile());
    expect(container.textContent).toContain("+12,0%");
  });
});

describe("a letra de um percentual longo no cartão", () => {
  const AREA_PX = 136;

  it("encolhe só o necessário: o número ocupa quase toda a área, sem passar dela", () => {
    const figure = "−5.540,38";
    // the server markup keeps the `cqw` that the test DOM drops from an inline style
    const markup = renderToStaticMarkup(
      <HeroPercent text={`${figure}%`} tile />
    );
    const size = (Number(FIT_IN_CQW.exec(markup)?.[1]) / 100) * AREA_PX;
    const width =
      ((figure.length + PERCENT_SIGN_EM) * MONO_ADVANCE_EM -
        decimalCommaPullEm(figure)) *
      size;
    expect(width).toBeLessThanOrEqual(AREA_PX);
    expect(width).toBeGreaterThan(AREA_PX * 0.92);
  });
});

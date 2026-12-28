// @vitest-environment happy-dom
import { MotionGlobalConfig } from "motion/react";
import type { ReactElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  type HeatmapDay,
  OnDemandHeatmap,
  OnDemandRingChart,
  OnDemandSparkline,
} from "./on-demand";

/** What the screen asked for reaches the drawing of the real chunk, through the loader. */

vi.mock("@visx/responsive", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useParentSize: () => ({
    height: 123,
    parentRef: { current: null },
    resize: () => undefined,
    width: 300,
  }),
}));

// happy-dom rejects the animations cancelled on the way out: they finish at once
MotionGlobalConfig.skipAnimations = true;

/** Eight weeks from Sunday the 26th of July, so August begins inside the map. */
const DAYS: HeatmapDay[] = Array.from({ length: 56 }, (_, index) => ({
  date: new Date(Date.UTC(2026, 6, 26 + index)).toISOString().slice(0, 10),
  known: true,
  level: 2,
}));

const noop = () => undefined;
const unmounts: (() => void)[] = [];

function render(ui: ReactElement) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  flushSync(() => root.render(ui));
  unmounts.push(() => {
    flushSync(() => root.unmount());
    container.remove();
  });
  return container;
}

// the first transform of the chart libraries takes longer than a `waitFor`; the loader still asks for them itself
beforeAll(async () => {
  await import("./charts");
  await import("./heatmap");
}, 60_000);

afterEach(() => {
  for (const unmount of unmounts.splice(0)) {
    unmount();
  }
});

describe("o desenho que chega sob demanda", () => {
  it("o minigráfico chega desenhado, na altura pedida", async () => {
    const container = render(
      <OnDemandSparkline height={48} still values={[1, 5, 2]} width={120} />
    );
    await vi.waitFor(() => {
      expect(container.querySelector("svg path")).not.toBeNull();
    });
    expect(
      container.querySelector<HTMLElement>("[aria-hidden='true']")?.style.height
    ).toBe("48px");
  });

  it("o anel desenha do tamanho pedido e com a marca da referência", async () => {
    const container = render(
      <OnDemandRingChart
        color="var(--chart-5)"
        marker={0.75}
        progress={0.5}
        size={96}
        strokeWidth={8}
      />
    );
    await vi.waitFor(() => {
      // the arc has its own drawing, apart from the one of the mark
      expect(
        container.querySelector("svg:not([data-ring-marker]) path")
      ).not.toBeNull();
    });
    expect(
      container.querySelector<HTMLElement>("[data-ring-chart]")?.style.width
    ).toBe("96px");
    expect(container.querySelector("[data-ring-marker] path")).not.toBeNull();
  });

  it("o mapa desenha um quadrado por dia, com os dias da semana e o mês", async () => {
    const container = render(
      <OnDemandHeatmap
        cell={12}
        days={DAYS}
        focus={null}
        gap={3}
        height={123}
        onRead={noop}
        still
        tip={null}
        today={DAYS.length - 1}
      />
    );
    await vi.waitFor(() => {
      expect(
        container.querySelectorAll("rect[style*='cursor: pointer']")
      ).toHaveLength(DAYS.length);
    });
    const labels = [...container.querySelectorAll("text")].map(
      (text) => text.textContent
    );
    expect(labels.sort()).toEqual(["ago", "qua", "seg", "set", "sex"]);
  });
});

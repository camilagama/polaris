// @vitest-environment happy-dom
import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChartBlockSkeleton } from "./home-chart";

// motion at its full level: what holds the line still on a phone is only what the block hands the drawing
vi.mock("@/lib/motion-level", () => ({ useMotionLevel: () => "full" }));
vi.mock("../lib/use-mobile", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/use-mobile")>()),
  useIsMobile: () => true,
}));

// the chunk of the charts is imported by the first test that draws, and that takes long on a busy machine
vi.setConfig({ testTimeout: 30_000 });

// happy-dom lays nothing out: the observed box reports a phone's width to the drawing
class BoxObserver {
  private readonly report: ResizeObserverCallback;
  constructor(report: ResizeObserverCallback) {
    this.report = report;
  }
  observe(target: Element) {
    const entry = {
      contentRect: { height: 140, left: 0, top: 0, width: 320 },
      target,
    } as ResizeObserverEntry;
    this.report([entry], this);
  }
  unobserve() {
    // nothing to release
  }
  disconnect() {
    // nothing to release
  }
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", BoxObserver);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("o esqueleto do gráfico do Início no celular", () => {
  it("o desenho fica parado: a grade sem a linha que anda, mesmo no nível cheio", async () => {
    const { container } = render(<ChartBlockSkeleton />);

    await waitFor(
      () => expect(container.querySelector(".chart-grid line")).not.toBeNull(),
      { timeout: 20_000 }
    );

    // the pulsing line comes one effect after the path it follows: the path is there with the grid, or never
    expect(container.querySelector("path[stroke='transparent']")).toBeNull();
    expect(
      container.querySelector('clipPath[id^="line-loading-clip"]')
    ).toBeNull();
  });
});

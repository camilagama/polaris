// @vitest-environment happy-dom
import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AreaChart } from "./area-chart";

/** The area chart with no point to draw: the block's loading state while `loading`, the named floor when not. */

vi.mock("@/lib/motion-level", () => ({ useMotionLevel: () => "full" }));

// happy-dom lays nothing out: the observed box reports 600 x 240 to the drawing
class BoxObserver {
  private readonly report: ResizeObserverCallback;
  constructor(report: ResizeObserverCallback) {
    this.report = report;
  }
  observe(target: Element) {
    const entry = {
      contentRect: { height: 240, left: 0, top: 0, width: 600 },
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

const money = (value: number) => `R$ ${value},00`;
const PULSE = 'clipPath[id^="line-loading-clip"]';

describe("AreaChart sem pontos", () => {
  it("carregando, não lê o dia que não existe nem desenha a segunda série", async () => {
    const note = vi.fn(() => "nota");
    const view = render(
      <AreaChart
        data={[]}
        formatValue={money}
        label="x"
        loading
        loadingLabel="Carregando"
        readingNote={note}
        secondary={{ data: [], legend: "Custos", name: "Custos" }}
        spokenNote={note}
      />
    );
    await waitFor(() =>
      expect(view.container.querySelector(".chart-grid line")).not.toBeNull()
    );
    expect(note).not.toHaveBeenCalled();
    expect(view.container.querySelector("input")).toBeNull();
    expect(view.container.querySelector("[data-chart-reading]")).toBeNull();
    expect(view.container.querySelector("[data-chart-empty]")).toBeNull();
    expect(view.container.innerHTML).not.toContain("NaN");
    // one pulsing line, the block's own: a second series with no point draws none
    await waitFor(() =>
      expect(view.container.querySelector(PULSE)).not.toBeNull()
    );
    expect(view.container.querySelectorAll(PULSE)).toHaveLength(1);
  });

  it("parado (`still`), mostra a grade e o texto sem a linha que anda, mesmo no nível cheio", async () => {
    const view = render(
      <AreaChart
        data={[]}
        formatValue={money}
        label="x"
        loading
        loadingLabel="Carregando"
        still
      />
    );
    await waitFor(() =>
      expect(view.container.querySelector(".chart-grid line")).not.toBeNull()
    );
    // the pulsing line comes one effect after the path it follows: with neither, there is nothing left to wait for
    expect(
      view.container.querySelector("path[stroke='transparent']")
    ).toBeNull();
    expect(view.container.querySelector(PULSE)).toBeNull();
    expect(view.container.textContent).toContain("Carregando");
  });

  it("sem carregar, continua a caixa vazia com o chão", () => {
    const view = render(
      <AreaChart data={[]} formatValue={money} label="Vendas, sem dados" />
    );
    const floor =
      view.container.querySelector<HTMLElement>("[data-chart-empty]");
    expect(floor?.getAttribute("aria-label")).toBe("Vendas, sem dados");
    expect(floor?.style.height).toBe("220px");
    expect(view.container.querySelector("svg")).toBeNull();
    expect(view.container.querySelector("input")).toBeNull();
  });
});

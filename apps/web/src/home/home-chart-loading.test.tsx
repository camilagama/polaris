// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AreaChart } from "@/ui/charts/area-chart";
import type { StoredPeriodSummary } from "../lib/period-summary-cache";
import { ChartBlock, ChartBlockSkeleton } from "./home-chart";

/**
 * "Vendas por dia" while the period is read, with the chart of the chunk mounted (not the box that holds its place):
 * the grid and "Carregando" where the drawing will be, in a box of the same height, with nothing made up on the axes.
 */

const state = vi.hoisted(() => ({
  level: "full" as "essential" | "full" | "none",
}));

vi.mock("@/lib/motion-level", () => ({ useMotionLevel: () => state.level }));

// the chunk of the charts is imported by the first test that draws, and that takes long on a busy machine
vi.setConfig({ testTimeout: 30_000 });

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
  state.level = "full";
  vi.stubGlobal("ResizeObserver", BoxObserver);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const SPOKEN = "Carregando o gráfico…";
const DIGIT = /\d/;
const money = (value: number) => `R$ ${value},00`;
const PULSE = 'clipPath[id^="line-loading-clip"]';

/** The skeleton, once the chunk opened and the drawing measured its box. */
async function loadingDrawing(grouped = false) {
  const view = render(<ChartBlockSkeleton grouped={grouped} />);
  const skeleton = view.container.querySelector<HTMLElement>(
    "[data-chart-skeleton]"
  );
  if (!skeleton) {
    throw new Error("no skeleton");
  }
  await waitFor(
    () => expect(skeleton.querySelector("[data-chart-loading]")).toBeNull(),
    { timeout: 20_000 }
  );
  return { ...view, skeleton };
}

/** The box the plot is drawn in. */
const plotBox = (root: Element) =>
  root.querySelector<HTMLElement>("[data-chart-area]")?.parentElement;

describe("o esqueleto do gráfico do Início com o gráfico já carregado", () => {
  it("desenha a grade e Carregando no lugar do desenho, não a caixa vazia", async () => {
    const { skeleton } = await loadingDrawing();
    expect(skeleton.querySelector("[data-chart-empty]")).toBeNull();
    await waitFor(() =>
      expect(
        skeleton.querySelectorAll(".chart-grid line").length
      ).toBeGreaterThan(1)
    );
    expect(skeleton.textContent).toContain("Carregando");
  });

  it("não escreve data nem valor nos eixos, não tem NaN nem controle para focar", async () => {
    const { container, skeleton } = await loadingDrawing();
    await waitFor(() =>
      expect(skeleton.querySelector(".chart-grid line")).not.toBeNull()
    );
    const drawing = skeleton.querySelector("[data-chart-area]");
    expect(drawing?.textContent).toContain("Carregando");
    expect(drawing?.textContent).not.toMatch(DIGIT);
    expect(drawing?.textContent).not.toContain("R$");
    expect(container.innerHTML).not.toContain("NaN");
    expect(
      skeleton.querySelectorAll("input, button, a, [tabindex]")
    ).toHaveLength(0);
  });

  it("diz a frase de carregando uma vez, e o desenho fica fora do leitor de tela", async () => {
    const { skeleton } = await loadingDrawing();
    await waitFor(() => expect(skeleton.textContent).toContain("Carregando"));
    expect(screen.getAllByText(SPOKEN)).toHaveLength(1);
    expect(screen.queryAllByRole("img")).toHaveLength(0);
    // the live region of the drawing's label is inside the hidden part: only the block speaks
    const statuses = screen.getAllByRole("status");
    expect(statuses).toHaveLength(1);
    expect(statuses[0]?.textContent).toContain(SPOKEN);
  });

  it("no nível cheio a linha do carregamento do bloco anda", async () => {
    const { skeleton } = await loadingDrawing();
    await waitFor(() =>
      expect(
        skeleton.querySelector('clipPath[id^="line-loading-clip"]')
      ).not.toBeNull()
    );
  });

  it.each(["essential", "none"] as const)(
    "no nível %s fica a grade parada, sem a linha que anda",
    async (level) => {
      state.level = level;
      const { skeleton } = await loadingDrawing();
      await waitFor(() =>
        expect(skeleton.querySelector(".chart-grid line")).not.toBeNull()
      );
      expect(skeleton.textContent).toContain("Carregando");
      // the pulsing line comes one effect after the path it follows: the path is there with the grid, or never
      expect(skeleton.querySelector("path[stroke='transparent']")).toBeNull();
      expect(
        skeleton.querySelector('clipPath[id^="line-loading-clip"]')
      ).toBeNull();
    }
  );

  it("a caixa do desenho tem a altura da do gráfico pronto", async () => {
    const { skeleton, unmount } = await loadingDrawing();
    const loading = plotBox(skeleton)?.style.height;
    unmount();
    const view = render(
      <ChartBlock
        summary={
          {
            daily: [
              { date: "2026-10-01", netSales: "10.00", salesCount: 1 },
              { date: "2026-10-02", netSales: "20.00", salesCount: 1 },
            ],
            period: { from: "2026-10-01", to: "2026-10-31" },
          } as unknown as StoredPeriodSummary
        }
        today="2026-10-02"
      />
    );
    const ready = plotBox(view.container)?.style.height;
    expect(ready).toBeTruthy();
    expect(loading).toBe(ready);
  });

  it("num cartão esticado, o desenho enche a caixa como o do gráfico pronto", async () => {
    const measure = HTMLElement.prototype.getBoundingClientRect;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
      function (this: HTMLElement) {
        return this.hasAttribute("data-chart-skeleton")
          ? ({ height: 400 } as DOMRect)
          : measure.call(this);
      }
    );
    const { skeleton } = await loadingDrawing();
    expect(plotBox(skeleton)?.style.height).toBe("400px");
  });
});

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

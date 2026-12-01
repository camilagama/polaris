// @vitest-environment happy-dom
import type { ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AreaChartProps } from "./area-chart";
import { EXTRA_HEIGHT as DRAWN_EXTRA_HEIGHT } from "./chart-data";
import type { SalesHeatmapProps } from "./sales-heatmap";

type OnDemand = typeof import("./on-demand");

const AREA_DATA = [
  { label: "17/10", value: 120 },
  { label: "18/10", value: 340 },
];
const EMPTY_SENTENCE = "Sem vendas no período";

const formatValue = (value: number) => `R$ ${value}`;
const noop = () => undefined;

const area = (extra: Partial<AreaChartProps> = {}) => ({
  data: AREA_DATA,
  formatValue,
  label: "Vendas",
  ...extra,
});

const ring = {
  color: "var(--chart-5)",
  progress: 0.5,
  size: 48,
  strokeWidth: 6,
} as const;
const sparkline = { values: [1, 2, 3] } as const;
const heatmap = {
  cell: 12,
  days: [],
  focus: null,
  gap: 3,
  height: 120,
  onRead: noop,
  tip: null,
  today: 0,
} satisfies SalesHeatmapProps & { height: number };

const chartsModule = () => ({
  AreaChart: () => <div data-testid="area-chart" />,
  RingChart: () => <div data-testid="ring-chart" />,
  Sparkline: () => <div data-testid="sparkline" />,
});
const heatmapModule = () => ({
  SalesHeatmap: () => <div data-testid="sales-heatmap" />,
});

function offline(): never {
  throw new Error("Failed to fetch dynamically imported module");
}

async function load({
  charts,
  map,
}: {
  charts: "fails" | "loads";
  map: "fails" | "loads";
}): Promise<OnDemand> {
  vi.resetModules();
  vi.doMock("./charts", charts === "loads" ? chartsModule : offline);
  vi.doMock("./heatmap", map === "loads" ? heatmapModule : offline);
  return await import("./on-demand");
}

const unmounts: (() => void)[] = [];

function render(ui: ReactElement) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  flushSync(() => root.render(ui));
  const unmount = () => {
    flushSync(() => root.unmount());
    container.remove();
  };
  unmounts.push(unmount);
  return { container, unmount };
}

function renderHook<T>(use: () => T) {
  const result = { current: undefined as T };
  function Probe() {
    result.current = use();
    return null;
  }
  render(<Probe />);
  return { result };
}

const waitFor = (check: () => void) => vi.waitFor(check);

const screen = {
  getAllByTestId: (id: string) =>
    Array.from(document.body.querySelectorAll(`[data-testid="${id}"]`)),
  getByTestId: (id: string) => {
    const found = document.body.querySelector(`[data-testid="${id}"]`);
    if (!found) {
      throw new Error(`no element with data-testid="${id}"`);
    }
    return found;
  },
  queryByTestId: (id: string) =>
    document.body.querySelector(`[data-testid="${id}"]`),
};

const box = (container: HTMLElement) =>
  container.querySelector<HTMLElement>("[data-chart-loading]");

describe("o bloco dos gráficos carregado sob demanda", () => {
  afterEach(() => {
    for (const unmount of unmounts.splice(0)) {
      unmount();
    }
    vi.doUnmock("./charts");
    vi.doUnmock("./heatmap");
    vi.restoreAllMocks();
  });

  describe("baixa", () => {
    it("o Sparkline guarda o lugar com uma caixa de 32 px escondida e desenha quando o bloco chega", async () => {
      const { OnDemandSparkline } = await load({
        charts: "loads",
        map: "loads",
      });
      const { container } = render(<OnDemandSparkline {...sparkline} />);
      const reserved = box(container);
      expect(reserved?.getAttribute("aria-hidden")).toBe("true");
      expect(reserved?.style.height).toBe("32px");
      expect(screen.queryByTestId("sparkline")).toBeNull();

      await waitFor(() => {
        expect(screen.getByTestId("sparkline")).toBeTruthy();
      });
      expect(box(container)).toBeNull();
    });

    it("o gráfico de área guarda 246 px com o piso e termina no desenho", async () => {
      const { EXTRA_HEIGHT, OnDemandAreaChart } = await load({
        charts: "loads",
        map: "loads",
      });
      expect(EXTRA_HEIGHT).toBe(DRAWN_EXTRA_HEIGHT);
      expect(EXTRA_HEIGHT).toBe(40);
      const { container } = render(<OnDemandAreaChart {...area()} />);
      expect(box(container)?.style.height).toBe("246px");
      expect(
        container.querySelector("[data-chart-floor]")?.getAttribute("style")
      ).toContain("bottom: 32px");

      await waitFor(() => {
        expect(screen.getByTestId("area-chart")).toBeTruthy();
      });
      expect(box(container)).toBeNull();
      expect(container.querySelector("[data-chart-floor]")).toBeNull();
    });

    it("o mapa guarda a altura que recebeu e desenha quando o bloco próprio chega", async () => {
      const { OnDemandHeatmap } = await load({ charts: "loads", map: "loads" });
      const { container } = render(<OnDemandHeatmap {...heatmap} />);
      expect(box(container)?.style.height).toBe("120px");
      await waitFor(() => {
        expect(screen.getByTestId("sales-heatmap")).toBeTruthy();
      });
    });
  });

  describe("já baixado", () => {
    it("um bloco já baixado desenha no primeiro render, sem caixa", async () => {
      const { OnDemandSparkline } = await load({
        charts: "loads",
        map: "loads",
      });
      const first = render(<OnDemandSparkline {...sparkline} />);
      await waitFor(() => {
        expect(screen.getByTestId("sparkline")).toBeTruthy();
      });
      first.unmount();

      const second = render(<OnDemandSparkline {...sparkline} />);
      expect(screen.getByTestId("sparkline")).toBeTruthy();
      expect(box(second.container)).toBeNull();
    });

    it("o mapa já baixado desenha no primeiro render, sem caixa", async () => {
      const { OnDemandHeatmap } = await load({ charts: "loads", map: "loads" });
      const first = render(<OnDemandHeatmap {...heatmap} />);
      await waitFor(() => {
        expect(screen.getByTestId("sales-heatmap")).toBeTruthy();
      });
      first.unmount();

      const second = render(<OnDemandHeatmap {...heatmap} />);
      expect(screen.getByTestId("sales-heatmap")).toBeTruthy();
      expect(box(second.container)).toBeNull();
    });
  });

  describe("o gráfico é reforço: sem o bloco, o texto da tela fica", () => {
    it("com o bloco dos gráficos falhando, o que a tela passou em failed toma o lugar e a caixa some", async () => {
      const { OnDemandAreaChart, OnDemandRingChart, OnDemandSparkline } =
        await load({ charts: "fails", map: "loads" });
      const failed = <span data-testid="texto" />;
      const views = [
        render(<OnDemandSparkline {...sparkline} failed={failed} />),
        render(<OnDemandRingChart {...ring} failed={failed} />),
        render(<OnDemandAreaChart {...area()} failed={failed} />),
      ];
      await waitFor(() => {
        expect(screen.getAllByTestId("texto")).toHaveLength(3);
      });
      for (const view of views) {
        expect(box(view.container)).toBeNull();
        expect(view.container.querySelectorAll("[data-testid]")).toHaveLength(
          1
        );
      }
      expect(screen.queryByTestId("sparkline")).toBeNull();
      expect(screen.queryByTestId("ring-chart")).toBeNull();
      expect(screen.queryByTestId("area-chart")).toBeNull();
    });

    it("com o mapa falhando, o que a tela passou em failed toma o lugar e a caixa some", async () => {
      const { OnDemandHeatmap } = await load({ charts: "loads", map: "fails" });
      const { container } = render(
        <OnDemandHeatmap {...heatmap} failed={<span data-testid="texto" />} />
      );
      await waitFor(() => {
        expect(screen.getByTestId("texto")).toBeTruthy();
      });
      expect(box(container)).toBeNull();
    });

    it("sem failed, o bloco falhando deixa o lugar vazio", async () => {
      const {
        OnDemandAreaChart,
        OnDemandHeatmap,
        OnDemandRingChart,
        OnDemandSparkline,
      } = await load({ charts: "fails", map: "fails" });
      const views = [
        render(<OnDemandSparkline {...sparkline} />),
        render(<OnDemandRingChart {...ring} />),
        render(<OnDemandAreaChart {...area()} />),
        render(<OnDemandHeatmap {...heatmap} />),
      ];
      await waitFor(() => {
        for (const view of views) {
          expect(box(view.container)).toBeNull();
        }
      });
      for (const view of views) {
        expect(view.container.childElementCount).toBe(0);
      }
    });
  });

  describe("um período sem nada a desenhar", () => {
    it("um período sem nada a desenhar mantém a frase quando o bloco falha", async () => {
      const { OnDemandAreaChart, useChartsFailed } = await load({
        charts: "fails",
        map: "loads",
      });
      const failure = renderHook(() => useChartsFailed());
      const { container } = render(
        <OnDemandAreaChart
          {...area({ data: [], empty: EMPTY_SENTENCE })}
          failed={<span data-testid="texto" />}
        />
      );
      await waitFor(() => {
        expect(failure.result.current).toBe(true);
      });
      const said = container.querySelector<HTMLElement>("[data-chart-empty]");
      expect(said?.textContent).toBe(EMPTY_SENTENCE);
      expect(said?.style.height).toBe("246px");
      expect(screen.queryByTestId("texto")).toBeNull();
      expect(box(container)).toBeNull();
    });
  });

  describe("os hooks de falha", () => {
    it("useChartsFailed é false enquanto carrega e quando baixa", async () => {
      const { OnDemandSparkline, useChartsFailed } = await load({
        charts: "loads",
        map: "loads",
      });
      const { result } = renderHook(() => useChartsFailed());
      render(<OnDemandSparkline {...sparkline} />);
      expect(result.current).toBe(false);
      await waitFor(() => {
        expect(screen.getByTestId("sparkline")).toBeTruthy();
      });
      expect(result.current).toBe(false);
    });

    it("useChartsFailed é false enquanto carrega e vira true depois da falha", async () => {
      const { useChartsFailed } = await load({ charts: "fails", map: "loads" });
      const { result } = renderHook(() => useChartsFailed());
      expect(result.current).toBe(false);
      await waitFor(() => {
        expect(result.current).toBe(true);
      });
    });

    it("o bloco dos gráficos e o do mapa falham cada um por si", async () => {
      const { useChartsFailed, useHeatmapFailed } = await load({
        charts: "fails",
        map: "loads",
      });
      const { result } = renderHook(() => ({
        charts: useChartsFailed(),
        map: useHeatmapFailed(),
      }));
      await waitFor(() => {
        expect(result.current.charts).toBe(true);
      });
      expect(result.current.map).toBe(false);
    });

    it("o mapa falhando não derruba os gráficos", async () => {
      const { useChartsFailed, useHeatmapFailed } = await load({
        charts: "loads",
        map: "fails",
      });
      const { result } = renderHook(() => ({
        charts: useChartsFailed(),
        map: useHeatmapFailed(),
      }));
      await waitFor(() => {
        expect(result.current.map).toBe(true);
      });
      expect(result.current.charts).toBe(false);
    });
  });

  describe("nova tentativa", () => {
    it("um download que falhou é tentado de novo pelo próximo gráfico que pedir", async () => {
      const { OnDemandSparkline } = await load({
        charts: "fails",
        map: "loads",
      });
      const first = render(
        <OnDemandSparkline
          {...sparkline}
          failed={<span data-testid="texto" />}
        />
      );
      await waitFor(() => {
        expect(screen.getByTestId("texto")).toBeTruthy();
      });
      first.unmount();

      vi.doMock("./charts", chartsModule);
      render(<OnDemandSparkline {...sparkline} />);
      await waitFor(() => {
        expect(screen.getByTestId("sparkline")).toBeTruthy();
      });
    });
  });
});

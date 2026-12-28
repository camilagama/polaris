// @vitest-environment happy-dom
import type { ReactElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SalesHeatmapProps } from "./sales-heatmap";

const noop = () => undefined;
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

const mapModule = () => ({
  SalesHeatmap: () => <p>mapa desenhado</p>,
});

function offline(): never {
  throw new Error("Failed to fetch dynamically imported module");
}

async function load(map: "fails" | "loads") {
  vi.resetModules();
  vi.doMock("./heatmap", map === "loads" ? mapModule : offline);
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

afterEach(() => {
  for (const unmount of unmounts.splice(0)) {
    unmount();
  }
  vi.doUnmock("./heatmap");
});

describe("o bloco do mapa carregado sob demanda", () => {
  it("o download que falhou é tentado de novo pelo próximo mapa", async () => {
    const { OnDemandHeatmap } = await load("fails");
    const failed = <p>sem mapa</p>;
    const first = render(<OnDemandHeatmap {...heatmap} failed={failed} />);
    await vi.waitFor(() => {
      expect(first.container.textContent).toBe("sem mapa");
    });
    first.unmount();

    vi.doMock("./heatmap", mapModule);
    const second = render(<OnDemandHeatmap {...heatmap} failed={failed} />);
    await vi.waitFor(() => {
      expect(second.container.textContent).toBe("mapa desenhado");
    });
  });

  it("enquanto o mapa baixa, a tela não é avisada de falha", async () => {
    const { useHeatmapFailed } = await load("loads");
    const seen: boolean[] = [];
    function Screen() {
      const failed = useHeatmapFailed();
      seen.push(failed);
      return <p>{failed ? "números no lugar do mapa" : "mapa"}</p>;
    }
    const { container } = render(<Screen />);
    expect(container.textContent).toBe("mapa");

    await vi.waitFor(() => {
      expect(seen.length).toBeGreaterThan(1);
    });
    expect(seen).not.toContain(true);
    expect(container.textContent).toBe("mapa");
  });
});

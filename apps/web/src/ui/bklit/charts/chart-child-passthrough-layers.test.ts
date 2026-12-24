// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AreaChart } from "../../charts/area-chart";

vi.mock("@visx/responsive", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useParentSize: () => ({
    height: 212,
    parentRef: { current: null },
    resize: () => undefined,
    width: 400,
  }),
}));

const mounted: (() => void)[] = [];

afterEach(() => {
  for (const unmount of mounted.splice(0)) {
    unmount();
  }
});

function mount() {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() => {
    root.render(
      createElement(AreaChart, {
        data: [
          { label: "17/10", value: 120 },
          { label: "18/10", value: 340 },
          { label: "19/10", value: 90 },
        ],
        formatValue: String,
        label: "Vendas por dia",
      })
    );
  });
  mounted.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  return host;
}

describe("the layers of the area chart with the entrance animation on", () => {
  it("clips the series and leaves the grid lines outside the clip", () => {
    const host = mount();
    const clipped = host.querySelector("[data-chart-area] g[clip-path]");
    const grid = host.querySelector("[data-chart-area] .chart-grid");
    expect(grid).not.toBeNull();
    expect(clipped?.querySelector("path")).toBeTruthy();
    expect(grid?.closest("[clip-path]")).toBeNull();
  });
});

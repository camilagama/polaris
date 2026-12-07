// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LOADING_ANNOUNCE_DELAY_MS, PageLoading } from "./page-loading";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLElement;
let root: Root;

function render(element: React.ReactElement) {
  act(() => root.render(element));
}

function advance(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

describe("PageLoading announce", () => {
  it("is born as an empty status", () => {
    render(<PageLoading label="Carregando sua loja…" />);
    const status = container.querySelector('[role="status"]');
    expect(status).not.toBeNull();
    expect(status?.textContent).toBe("");
  });

  it("stays empty at 299 ms and has the label at 300 ms", () => {
    render(<PageLoading label="Carregando sua loja…" />);
    advance(LOADING_ANNOUNCE_DELAY_MS - 1);
    expect(container.querySelector('[role="status"]')?.textContent).toBe("");
    advance(1);
    expect(container.querySelector('[role="status"]')?.textContent).toBe(
      "Carregando sua loja…"
    );
  });

  it("never receives the label when it unmounts before the delay", () => {
    render(<PageLoading label="Carregando sua loja…" />);
    advance(200);
    act(() => root.unmount());
    expect(vi.getTimerCount()).toBe(0);
    advance(LOADING_ANNOUNCE_DELAY_MS);
    expect(container.textContent).toBe("");
    root = createRoot(container);
  });

  it("is not a live region with announce={false}, and the label is there at once", () => {
    render(<PageLoading announce={false} label="Preparando…" />);
    expect(container.querySelector('[role="status"]')).toBeNull();
    expect(container.querySelector("p")?.textContent).toBe("Preparando…");
    expect(container.querySelector("p")?.className).toBe("sr-only");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("puts the label in at once when there is no skeleton", () => {
    render(<PageLoading label="Não disponível" skeleton={false} />);
    expect(container.querySelector("p")?.textContent).toBe("Não disponível");
    expect(vi.getTimerCount()).toBe(0);
  });
});

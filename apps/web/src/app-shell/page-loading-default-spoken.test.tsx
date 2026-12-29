// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PageLoading } from "./page-loading";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLElement;
let root: Root;

const spoken = () =>
  container.querySelector('[role="status"]')?.textContent ?? null;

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

describe("PageLoading sem texto dado", () => {
  it("a região nasce vazia e diz “Carregando…” 300 ms depois", () => {
    act(() => root.render(<PageLoading />));
    advance(299);
    expect(spoken()).toBe("");

    advance(1);
    expect(spoken()).toBe("Carregando…");
  });
});

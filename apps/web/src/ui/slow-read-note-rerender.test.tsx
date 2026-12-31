// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SLOW_READ_TEXT } from "@/lib/read-wait-text";
import { SlowReadNote } from "./slow-read-note";

let root: Root | null = null;
let host: HTMLElement | null = null;

beforeEach(() => {
  vi.useFakeTimers();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  vi.useRealTimers();
});

function draw() {
  act(() => {
    root?.render(<SlowReadNote />);
  });
}

function advance(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

const announced = () => host?.querySelector("[role='status']")?.textContent;

describe("a frase da demora numa tela que se redesenha", () => {
  it("chega aos 3 s do começo da leitura, sem recomeçar a contagem", () => {
    draw();
    advance(2000);
    draw();
    advance(999);
    expect(announced()).toBe("");

    advance(1);

    expect(announced()).toBe(SLOW_READ_TEXT);
  });
});

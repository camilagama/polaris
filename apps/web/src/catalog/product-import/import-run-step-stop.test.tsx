// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ImportReadyRow } from "../product-import-rows";
import { createImportRun } from "../product-import-send";
import { ImportRunStep } from "./import-run-step";
const noop = () => undefined;

/**
 * The button that stops the import keeps one width through its labels, so the footer does not jump under the finger
 * that just tapped it ("Parar depois desta linha" turns into "Parando depois desta linha…").
 */
const NOW = new Date("2026-10-14T15:00:00.000Z");

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const row = (n: number): ImportReadyRow => ({
  categoryId: null,
  description: null,
  initialStock: null,
  listPrice: null,
  name: `Produto ${n}`,
  rowNumber: n + 1,
  source: {} as ImportReadyRow["source"],
});

function draw(overrides: { resumeAt?: number | null; stopping?: boolean }) {
  const ids = ["a", "b", "c", "d", "e", "f", "g", "h"];
  const run = createImportRun(
    [row(1), row(2), row(3)],
    () => ids.shift() ?? "z"
  );
  return render(
    <ImportRunStep
      bodyRef={createRef<HTMLDivElement>()}
      offline={null}
      onContinue={noop}
      onFinish={noop}
      onSkip={noop}
      onStop={noop}
      online
      pace={null}
      pause={null}
      resumeAt={overrides.resumeAt ?? null}
      run={run}
      stopping={overrides.stopping ?? false}
      timeZone="America/Sao_Paulo"
    />
  );
}

const MIN_WIDTH = "min-w-60";

describe("the stop button of the import", () => {
  it("has the same minimum width while rows go, after the tap and in the pause of the regime", () => {
    const widths: string[] = [];
    for (const [name, props] of [
      ["Parar depois desta linha", {}],
      ["Parando depois desta linha…", { stopping: true }],
      ["Parar a importação", { resumeAt: NOW.getTime() + 60_000 }],
    ] as const) {
      draw(props);
      const button = screen.getByRole("button", { name });
      expect(button.className).toContain(MIN_WIDTH);
      widths.push(button.className);
      cleanup();
    }
    expect(new Set(widths).size).toBe(1);
  });

  it("after the tap the button is still on screen, reachable and off for a second tap", () => {
    draw({ stopping: true });
    const button = screen.getByRole("button", {
      name: "Parando depois desta linha…",
    });
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(button.hasAttribute("disabled")).toBe(false);
  });
});

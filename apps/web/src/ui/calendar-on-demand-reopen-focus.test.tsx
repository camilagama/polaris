// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DatePicker } from "./date-picker";

/** The first load of the real calendar module (date-fns, react-day-picker) is slow on a small machine. */
const SLOW_IMPORT = 10_000;
vi.setConfig({ testTimeout: 20_000 });

const TODAY = "2026-10-24";
const noop = () => undefined;
let unmount: (() => void) | null = null;

afterEach(() => {
  unmount?.();
  unmount = null;
  document.body.replaceChildren();
});

async function until(check: () => unknown) {
  await vi.waitFor(
    async () => {
      await act(async () => undefined);
      if (!check()) {
        throw new Error("ainda não");
      }
    },
    { timeout: SLOW_IMPORT }
  );
}

const onDay = () =>
  (document.activeElement as HTMLElement | null)?.getAttribute("data-day");

describe("o calendário que já foi baixado", () => {
  it("abre de novo com o foco no dia, para escolher pelo teclado", async () => {
    Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    unmount = () => {
      act(() => root.unmount());
      host.remove();
    };
    act(() =>
      root.render(
        <DatePicker
          label="Data da despesa"
          onValueChange={noop}
          today={TODAY}
          value={null}
        />
      )
    );
    const open = host.querySelector<HTMLButtonElement>(
      '[data-slot="popover-trigger"]'
    );
    act(() => open?.click());
    await until(onDay);
    act(() => {
      document.activeElement?.dispatchEvent(
        new KeyboardEvent("keydown", { bubbles: true, key: "Escape" })
      );
    });
    await until(() => !document.querySelector('[role="dialog"]'));

    act(() => open?.click());
    await until(onDay);
    expect(onDay()).toBe(TODAY);
  });
});

// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * The calendar starts downloading when the pointer or the focus reaches the button of the picker, so the month is there
 * when it opens. The download state lives at module level: each test loads the modules anew.
 */
vi.setConfig({ testTimeout: 20_000 });

let unmount: (() => void) | null = null;

afterEach(() => {
  unmount?.();
  unmount = null;
  vi.doUnmock("./calendar");
  vi.resetModules();
  document.body.replaceChildren();
});

const noop = () => undefined;

async function fresh() {
  vi.resetModules();
  // loaded before the test acts, so the download the button starts only has promises left to settle
  const calendar = await vi.importActual("./calendar");
  const asked = vi.fn();
  vi.doMock("./calendar", () => {
    asked();
    return calendar;
  });
  const [react, client, picker] = await Promise.all([
    import("react"),
    import("react-dom/client"),
    import("./date-picker"),
  ]);
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = client.createRoot(host);
  unmount = () => {
    react.act(() => root.unmount());
    host.remove();
  };
  react.act(() =>
    root.render(
      <picker.DatePicker
        label="Data da despesa"
        onValueChange={noop}
        today="2026-10-24"
        value={null}
      />
    )
  );
  const trigger = host.querySelector<HTMLButtonElement>(
    '[data-slot="popover-trigger"]'
  ) as HTMLButtonElement;
  return { act: react.act, asked, trigger };
}

describe.each([
  ["o foco", (button: HTMLButtonElement) => button.focus()],
  [
    "o ponteiro",
    (button: HTMLButtonElement) => {
      button.dispatchEvent(
        new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" })
      );
    },
  ],
])("%s no botão da data", (_name, reach) => {
  it("já baixa o calendário: ao abrir, o mês está lá, sem a caixa de espera", async () => {
    const app = await fresh();
    expect(app.asked).not.toHaveBeenCalled();

    app.act(() => reach(app.trigger));
    await vi.dynamicImportSettled();
    expect(app.asked).toHaveBeenCalledOnce();
    // one turn of the event loop drains the promises between the module and the picker that asked for it
    await new Promise((resolve) => setImmediate(resolve));

    // a synchronous act: what the first render draws, before any promise of the download resolves
    app.act(() => app.trigger.click());
    expect(document.querySelector("[data-calendar-loading]")).toBeNull();
    expect(document.querySelector("button[data-day]")).not.toBeNull();
  });
});

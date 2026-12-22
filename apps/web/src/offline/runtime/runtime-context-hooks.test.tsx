// @vitest-environment happy-dom
import { act, cleanup, render } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import type { OfflineRuntime, RuntimeSnapshot } from "./offline-runtime";
import {
  RuntimeContext,
  useOfflineRuntime,
  useRuntimeSnapshot,
} from "./runtime-context";

function fakeRuntime(first: string) {
  let figures = { label: first } as unknown as RuntimeSnapshot;
  const listeners = new Set<() => void>();
  const runtime = {
    getSnapshot: () => figures,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  } as unknown as OfflineRuntime;
  return {
    listeners,
    runtime,
    update: (label: string) => {
      figures = { label } as unknown as RuntimeSnapshot;
      for (const listener of listeners) {
        listener();
      }
    },
  };
}

function Probe() {
  const runtime = useOfflineRuntime();
  const snapshot = useRuntimeSnapshot() as unknown as { label: string } | null;
  return (
    <p data-testid="probe">
      {runtime === null ? "no-runtime" : "runtime"}:
      {snapshot === null ? "no-figures" : snapshot.label}
    </p>
  );
}

afterEach(cleanup);

describe("the runtime of the page, read by its hooks", () => {
  it("is null, and so are its figures, where the offline runtime is not enabled", () => {
    const view = render(<Probe />);

    expect(view.getByTestId("probe").textContent).toBe("no-runtime:no-figures");
  });

  it("shows the figures of the runtime and follows them as they change", () => {
    const { listeners, runtime, update } = fakeRuntime("first");
    const view = render(
      <RuntimeContext.Provider value={runtime}>
        <Probe />
      </RuntimeContext.Provider>
    );

    expect(view.getByTestId("probe").textContent).toBe("runtime:first");
    expect(listeners.size).toBe(1);

    act(() => update("second"));

    expect(view.getByTestId("probe").textContent).toBe("runtime:second");

    view.unmount();

    expect(listeners.size).toBe(0);
  });

  it("gives a static render the same figures", () => {
    const { runtime } = fakeRuntime("first");

    const html = renderToString(
      <RuntimeContext.Provider value={runtime}>
        <Probe />
      </RuntimeContext.Provider>
    );

    expect(html.replaceAll("<!-- -->", "")).toContain("runtime:first");
  });

  it("lets a screen without the runtime come and go without error", () => {
    const view = render(<Probe />);

    expect(() => view.unmount()).not.toThrow();
  });
});

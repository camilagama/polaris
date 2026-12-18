// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useGuardedDialog } from "./use-guarded-dialog";

type Handlers = ReturnType<typeof useGuardedDialog>;

const unmounts: (() => void)[] = [];

function renderGuard(
  busy: boolean,
  onDismiss: () => void,
  onClosed: () => void
) {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const result = { current: undefined as unknown as Handlers };
  function Probe() {
    result.current = useGuardedDialog({ busy, onClosed, onDismiss });
    return null;
  }
  act(() => {
    root.render(<Probe />);
  });
  unmounts.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  return result;
}

describe("useGuardedDialog", () => {
  const onDismiss = vi.fn();
  const onClosed = vi.fn();

  beforeEach(() => {
    onDismiss.mockClear();
    onClosed.mockClear();
  });

  afterEach(() => {
    for (const unmount of unmounts.splice(0)) {
      unmount();
    }
  });

  it("does not dismiss while busy", () => {
    const guard = renderGuard(true, onDismiss, onClosed);
    guard.current.onOpenChange(false);
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it("dismisses when not busy", () => {
    const guard = renderGuard(false, onDismiss, onClosed);
    guard.current.onOpenChange(false);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("never dismisses on an open request", () => {
    const guard = renderGuard(false, onDismiss, onClosed);
    guard.current.onOpenChange(true);
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it("reports the end of the close transition only", () => {
    const guard = renderGuard(false, onDismiss, onClosed);
    guard.current.onOpenChangeComplete(true);
    expect(onClosed).not.toHaveBeenCalled();
    guard.current.onOpenChangeComplete(false);
    expect(onClosed).toHaveBeenCalledTimes(1);
  });

  it("reports the end of the close transition even while busy", () => {
    const guard = renderGuard(true, onDismiss, onClosed);
    guard.current.onOpenChangeComplete(false);
    expect(onClosed).toHaveBeenCalledTimes(1);
  });
});

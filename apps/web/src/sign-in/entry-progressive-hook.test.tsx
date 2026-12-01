// @vitest-environment happy-dom
import { act, cleanup, render, renderHook } from "@testing-library/react";
import type { KeyboardEvent } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Progressive, useProgressive, useReveal } from "./entry-ui";

// the client of the server reads `window` when it loads: nothing here talks to it
vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

const COMPLETE = "ana@loja.com";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function keyEvent(key: string, value: string) {
  const preventDefault = vi.fn();
  const event = {
    currentTarget: { value },
    key,
    preventDefault,
  } as unknown as KeyboardEvent<HTMLInputElement>;
  return { event, preventDefault };
}

function hookWith(pending = false) {
  const passwordRef = { current: document.createElement("input") };
  document.body.append(passwordRef.current);
  const focus = vi.fn();
  passwordRef.current.focus = focus;
  const view = renderHook(
    ({ busy }: { busy: boolean }) => useProgressive(passwordRef, busy),
    { initialProps: { busy: pending } }
  );
  return { focus, view };
}

/** The region and the password in one tree, so `focus` can look at the region at the instant it is called. */
function regionWithPassword() {
  const seen: { openAtFocus: boolean | null; options: unknown } = {
    openAtFocus: null,
    options: undefined,
  };
  let api: ReturnType<typeof useProgressive> | undefined;
  const ref = { current: null as HTMLInputElement | null };
  function Harness() {
    api = useProgressive(ref, false);
    return (
      <Progressive open={api.open}>
        <input />
      </Progressive>
    );
  }
  const { container } = render(<Harness />);
  const input = container.querySelector("input") as HTMLInputElement;
  ref.current = input;
  input.focus = (options?: FocusOptions) => {
    seen.openAtFocus =
      input.closest("[data-slot=progressive]")?.hasAttribute("data-open") ??
      null;
    seen.options = options;
  };
  return {
    api: () => api as ReturnType<typeof useProgressive>,
    seen,
  };
}

describe("the password region opens after the e-mail", () => {
  it("opens with a complete address, stays open while it is corrected and closes only with the field empty", () => {
    const { view } = hookWith();
    expect(view.result.current.open).toBe(false);

    act(() => view.result.current.followEmail("ana@loja"));
    expect(view.result.current.open).toBe(false);

    act(() => view.result.current.followEmail(COMPLETE));
    expect(view.result.current.open).toBe(true);

    act(() => view.result.current.followEmail("ana@loja"));
    expect(view.result.current.open).toBe(true);
    act(() => view.result.current.followEmail("a"));
    expect(view.result.current.open).toBe(true);

    act(() => view.result.current.followEmail(""));
    expect(view.result.current.open).toBe(false);
  });

  it("opens when a password arrives and keeps open when it is emptied", () => {
    const { view } = hookWith();
    act(() => view.result.current.followPassword("x"));
    expect(view.result.current.open).toBe(true);

    act(() => view.result.current.followPassword(""));
    expect(view.result.current.open).toBe(true);
  });

  it("during a submit the region stays open, even with the e-mail emptied", () => {
    const { view } = hookWith();
    act(() => view.result.current.followEmail(COMPLETE));
    expect(view.result.current.open).toBe(true);

    view.rerender({ busy: true });
    act(() => view.result.current.followEmail("a"));
    expect(view.result.current.open).toBe(true);
    act(() => view.result.current.followEmail(""));
    expect(view.result.current.open).toBe(true);
  });
});

describe("Enter in the e-mail while the region is closed", () => {
  it("with a complete address the focus only goes to the password after the region opened, without scrolling", () => {
    const { api, seen } = regionWithPassword();
    const { event, preventDefault } = keyEvent("Enter", COMPLETE);
    const onIncomplete = vi.fn();

    act(() => api().emailKeyDown(event, onIncomplete));

    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(onIncomplete).not.toHaveBeenCalled();
    expect(api().open).toBe(true);
    expect(seen.openAtFocus).toBe(true);
    expect(seen.options).toEqual({ preventScroll: true });
  });

  it("with an incomplete address says so once and neither opens the region nor moves the focus", () => {
    const { focus, view } = hookWith();
    const { event, preventDefault } = keyEvent("Enter", "ana@loja");
    const onIncomplete = vi.fn();

    act(() => view.result.current.emailKeyDown(event, onIncomplete));

    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(onIncomplete).toHaveBeenCalledTimes(1);
    expect(onIncomplete).toHaveBeenCalledWith("ana@loja");
    expect(view.result.current.open).toBe(false);
    expect(focus).not.toHaveBeenCalled();
  });

  it("with the region open Enter is left alone to submit the form, and so are other keys with it closed", () => {
    const { focus, view } = hookWith();
    const onIncomplete = vi.fn();

    for (const key of ["a", "Tab"]) {
      const { event, preventDefault } = keyEvent(key, COMPLETE);
      act(() => view.result.current.emailKeyDown(event, onIncomplete));
      expect(preventDefault).not.toHaveBeenCalled();
    }
    expect(view.result.current.open).toBe(false);

    act(() => view.result.current.followEmail(COMPLETE));
    const { event, preventDefault } = keyEvent("Enter", COMPLETE);
    act(() => view.result.current.emailKeyDown(event, onIncomplete));

    expect(preventDefault).not.toHaveBeenCalled();
    expect(onIncomplete).not.toHaveBeenCalled();
    expect(focus).not.toHaveBeenCalled();
  });
});

describe("the content of the region is clipped until it settled", () => {
  const inner = (container: HTMLElement) =>
    container.querySelector("[data-slot=progressive] > div") as HTMLElement;
  const outer = (container: HTMLElement) =>
    container.querySelector("[data-slot=progressive]") as HTMLElement;

  it("is marked open at once but only stops clipping after 260 ms, and clips again at once when it closes", () => {
    const { container, rerender } = render(
      <Progressive open={false}>
        <input />
      </Progressive>
    );
    expect(outer(container).hasAttribute("data-open")).toBe(false);
    expect(inner(container).className).toContain("overflow-hidden");

    rerender(
      <Progressive open>
        <input />
      </Progressive>
    );
    expect(outer(container).hasAttribute("data-open")).toBe(true);
    expect(inner(container).className).toContain("overflow-hidden");

    act(() => {
      vi.advanceTimersByTime(259);
    });
    expect(inner(container).className).toContain("overflow-hidden");

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(inner(container).className).toContain("overflow-visible");
    expect(inner(container).className).not.toContain("overflow-hidden");

    rerender(
      <Progressive open={false}>
        <input />
      </Progressive>
    );
    expect(outer(container).hasAttribute("data-open")).toBe(false);
    expect(inner(container).className).toContain("overflow-hidden");
  });
});

describe("show and hide of the password", () => {
  it("starts hidden, toggles, and hide puts it back to hidden after a toggle and stays hidden", () => {
    const { result } = renderHook(() => useReveal());
    expect(result.current[0]).toBe(false);

    act(() => result.current[1]());
    expect(result.current[0]).toBe(true);

    act(() => result.current[2]());
    expect(result.current[0]).toBe(false);

    act(() => result.current[2]());
    expect(result.current[0]).toBe(false);

    act(() => result.current[1]());
    act(() => result.current[1]());
    expect(result.current[0]).toBe(false);
  });
});

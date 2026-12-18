// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hasUnsentWork } from "./unsent-work";
import { useKeptDraft } from "./use-kept-draft";

interface Draft {
  name: string;
  note: string;
}

const START: Draft = { name: "", note: "" };

beforeEach(() => {
  expect(hasUnsentWork()).toBe(false);
});

afterEach(() => {
  cleanup();
});

function setup(
  kept: Draft | null,
  isChanged?: (d: Draft, i: Draft) => boolean
) {
  const start = vi.fn(() => ({ ...START }));
  const onDraftChange = vi.fn();
  const view = renderHook(() =>
    useKeptDraft({
      kept,
      start,
      onDraftChange,
      ...(isChanged ? { isChanged } : {}),
    })
  );
  return { onDraftChange, start, view };
}

describe("useKeptDraft", () => {
  it("starts from the start point and is not changed when nothing was kept", () => {
    const { onDraftChange, view } = setup(null);
    expect(view.result.current.draft).toEqual(START);
    expect(view.result.current.changed).toBe(false);
    expect(onDraftChange).toHaveBeenLastCalledWith(null);
  });

  it("marks a kept draft that differs from the start as changed and hands it to onDraftChange", () => {
    const kept = { name: "Aluguel", note: "" };
    const { onDraftChange, view } = setup(kept);
    expect(view.result.current.draft).toBe(kept);
    expect(view.result.current.changed).toBe(true);
    expect(onDraftChange).toHaveBeenLastCalledWith(kept);
  });

  it("hands null to onDraftChange once the draft is back at the start", () => {
    const { onDraftChange, view } = setup({ name: "Aluguel", note: "" });
    act(() => view.result.current.setDraft({ ...START }));
    expect(view.result.current.changed).toBe(false);
    expect(onDraftChange).toHaveBeenLastCalledWith(null);
  });

  it("keeps what was typed after the first change", () => {
    const { onDraftChange, view } = setup(null);
    act(() => view.result.current.setDraft((d) => ({ ...d, note: "x" })));
    expect(view.result.current.changed).toBe(true);
    expect(onDraftChange).toHaveBeenLastCalledWith({ name: "", note: "x" });
  });

  it("calls start once only, however many times it renders", () => {
    const { start, view } = setup(null);
    act(() => view.result.current.setDraft((d) => ({ ...d, name: "a" })));
    view.rerender();
    view.rerender();
    expect(start).toHaveBeenCalledTimes(1);
  });

  it("uses the given isChanged in place of the field-by-field comparison", () => {
    const isChanged = vi.fn((draft: Draft) => draft.name.trim() !== "");
    const { onDraftChange, view } = setup({ name: "  ", note: "x" }, isChanged);
    expect(view.result.current.changed).toBe(false);
    expect(onDraftChange).toHaveBeenLastCalledWith(null);
    act(() => view.result.current.setDraft({ name: "a", note: "" }));
    expect(view.result.current.changed).toBe(true);
    expect(isChanged).toHaveBeenCalled();
  });

  it("holds the swap while the draft differs from the start and releases it when it is back", () => {
    const { view } = setup({ name: "Aluguel", note: "" });
    expect(hasUnsentWork()).toBe(true);
    act(() => view.result.current.setDraft({ ...START }));
    expect(hasUnsentWork()).toBe(false);
    view.unmount();
    expect(hasUnsentWork()).toBe(false);
  });

  it("keeps the start point fixed when kept or start change after mounting", () => {
    const view = renderHook(
      ({ start }: { start: () => Draft }) =>
        useKeptDraft({ kept: null, start, onDraftChange: vi.fn() }),
      { initialProps: { start: () => ({ ...START }) } }
    );
    view.rerender({ start: () => ({ name: "outro", note: "" }) });
    expect(view.result.current.draft).toEqual(START);
    expect(view.result.current.changed).toBe(false);
  });
});

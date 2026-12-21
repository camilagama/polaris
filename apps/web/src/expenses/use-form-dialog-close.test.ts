// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useFormDialog } from "./use-form-dialog";

interface Item {
  id: string;
  version: number;
}

const onOpen = vi.fn();
const originOf = vi.fn();

afterEach(cleanup);

describe("useFormDialog: close", () => {
  it("close shuts the dialog even while a command runs", () => {
    const mounted = renderHook(
      ({ busy }) => useFormDialog<Item, string>({ busy, onOpen, originOf }),
      { initialProps: { busy: false } }
    );
    act(() => {
      mounted.result.current.openForm("new");
    });
    expect(mounted.result.current.open).toBe(true);

    mounted.rerender({ busy: true });
    act(() => {
      mounted.result.current.close();
    });

    expect(mounted.result.current.open).toBe(false);
    expect(mounted.result.current.dialog.open).toBe(false);
  });
});

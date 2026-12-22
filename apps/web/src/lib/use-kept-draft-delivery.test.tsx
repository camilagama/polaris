// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useKeptDraft } from "./use-kept-draft";

interface Draft {
  name: string;
}

afterEach(cleanup);

describe("useKeptDraft entrega cada digitação ao pai", () => {
  it("depois da primeira letra, cada letra nova chega a onDraftChange: o que volta ao reabrir é o texto inteiro", () => {
    const onDraftChange = vi.fn();
    const { result } = renderHook(() =>
      useKeptDraft<Draft>({
        kept: null,
        onDraftChange,
        start: () => ({ name: "" }),
      })
    );

    act(() => result.current.setDraft({ name: "A" }));
    expect(onDraftChange).toHaveBeenLastCalledWith({ name: "A" });

    act(() => result.current.setDraft({ name: "Al" }));
    expect(onDraftChange).toHaveBeenLastCalledWith({ name: "Al" });

    act(() => result.current.setDraft({ name: "Alu" }));
    expect(onDraftChange).toHaveBeenLastCalledWith({ name: "Alu" });
  });
});

// @vitest-environment happy-dom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useExpenseRules } from "./use-expense-rules";

const listRules = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    expense: {
      listRules: (input: unknown) => listRules(input),
    },
  },
}));

vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));

afterEach(cleanup);

beforeEach(() => {
  listRules.mockReset();
  listRules.mockResolvedValue({ rules: [{ id: "one" }] });
});

describe("useExpenseRules: the answer of a reload that is the newest read", () => {
  it("is true when the read worked", async () => {
    const { result } = renderHook(() => useExpenseRules("org-a", true));
    await waitFor(() => expect(result.current.state.isLoading).toBe(false));

    let answer: boolean | undefined;
    await act(async () => {
      answer = await result.current.reload();
    });

    expect(answer).toBe(true);
    expect(result.current.state.error).toBeNull();
  });

  it("is false when the read failed", async () => {
    const { result } = renderHook(() => useExpenseRules("org-a", true));
    await waitFor(() => expect(result.current.state.isLoading).toBe(false));
    listRules.mockRejectedValueOnce({ code: "INTERNAL_SERVER_ERROR" });

    let answer: boolean | undefined;
    await act(async () => {
      answer = await result.current.reload();
    });

    expect(answer).toBe(false);
    expect(result.current.state.error).not.toBeNull();
  });
});

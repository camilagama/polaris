// @vitest-environment happy-dom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { useGoogleStart } from "./google-start";

afterEach(cleanup);

describe("useGoogleStart antes do clique", () => {
  it("o botão nasce pronto, sem estar pendente nem com falha", () => {
    const { result } = renderHook(() => useGoogleStart(undefined));

    expect(result.current.starting).toBe(false);
    expect(result.current.startedRef.current).toBe(false);
    expect(result.current.failure).toBeNull();
  });
});

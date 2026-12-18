// @vitest-environment happy-dom
import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useReconnectNotice } from "./use-reconnect-notice";

const NOTICE = "A conexão voltou.";

function mount(online: boolean) {
  return renderHook(({ on }) => useReconnectNotice(on, NOTICE), {
    initialProps: { on: online },
  });
}

describe("useReconnectNotice", () => {
  it("starts empty", () => {
    expect(mount(false).result.current).toBe("");
  });

  it("stays empty when it opens with a connection", () => {
    const { rerender, result } = mount(true);
    expect(result.current).toBe("");
    rerender({ on: true });
    expect(result.current).toBe("");
  });

  it("gives the notice when the connection drops and comes back", () => {
    const { rerender, result } = mount(true);
    rerender({ on: false });
    expect(result.current).toBe("");
    rerender({ on: true });
    expect(result.current).toBe(NOTICE);
  });

  it("empties again when the connection drops", () => {
    const { rerender, result } = mount(false);
    rerender({ on: true });
    expect(result.current).toBe(NOTICE);
    rerender({ on: false });
    expect(result.current).toBe("");
  });

  it("speaks again on the second return", () => {
    const { rerender, result } = mount(true);
    rerender({ on: false });
    rerender({ on: true });
    expect(result.current).toBe(NOTICE);
    rerender({ on: false });
    expect(result.current).toBe("");
    rerender({ on: true });
    expect(result.current).toBe(NOTICE);
  });
});

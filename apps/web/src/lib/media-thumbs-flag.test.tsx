// @vitest-environment happy-dom
import { cleanup, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it } from "vitest";
import {
  MediaThumbsFlagProvider,
  useMediaThumbsEnabled,
} from "./media-thumbs-flag";

function withFlag(value: boolean) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <MediaThumbsFlagProvider value={value}>
        {children}
      </MediaThumbsFlagProvider>
    );
  };
}

describe("useMediaThumbsEnabled", () => {
  afterEach(() => {
    cleanup();
  });

  it("is off outside the provider", () => {
    const { result } = renderHook(() => useMediaThumbsEnabled());
    expect(result.current).toBe(false);
  });

  it("is on when the provider says so", () => {
    const { result } = renderHook(() => useMediaThumbsEnabled(), {
      wrapper: withFlag(true),
    });
    expect(result.current).toBe(true);
  });

  it("is off when the provider says so", () => {
    const { result } = renderHook(() => useMediaThumbsEnabled(), {
      wrapper: withFlag(false),
    });
    expect(result.current).toBe(false);
  });
});

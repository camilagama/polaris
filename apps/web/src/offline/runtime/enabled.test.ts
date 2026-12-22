import { afterEach, describe, expect, it, vi } from "vitest";

async function flagWith(value: string | undefined): Promise<boolean> {
  vi.resetModules();
  if (value === undefined) {
    vi.stubEnv("VITE_OFFLINE_RUNTIME_ENABLED", undefined as unknown as string);
  } else {
    vi.stubEnv("VITE_OFFLINE_RUNTIME_ENABLED", value);
  }
  return (await import("./enabled")).OFFLINE_RUNTIME_ENABLED;
}

describe("the build flag of the offline runtime", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("is on only for the exact text true", async () => {
    expect(await flagWith("true")).toBe(true);
  });

  it("is off when unset and for anything else, so no offline code runs by accident", async () => {
    expect(await flagWith(undefined)).toBe(false);
    expect(await flagWith("false")).toBe(false);
    expect(await flagWith("1")).toBe(false);
    expect(await flagWith("TRUE")).toBe(false);
    expect(await flagWith("")).toBe(false);
  });
});

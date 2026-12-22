import { afterEach, describe, expect, it, vi } from "vitest";
import { uuidv7 } from "./uuidv7";

const filled = (value: number) => () => new Uint8Array(16).fill(value);

afterEach(() => {
  vi.useRealTimers();
});

describe("uuidv7 bits", () => {
  it("keeps the four low bits of the random byte in the version byte", () => {
    expect(uuidv7(0, filled(0xff))).toBe(
      "00000000-0000-7fff-bfff-ffffffffffff"
    );
    expect(uuidv7(0, filled(0x0f))).toBe(
      "00000000-0000-7f0f-8f0f-0f0f0f0f0f0f"
    );
  });

  it("keeps the six low bits of the random byte in the variant byte", () => {
    const bytes = () => {
      const random = new Uint8Array(16);
      random[8] = 0xff;
      return random;
    };
    expect(uuidv7(0, bytes).slice(19, 23)).toBe("bf00");
    const fortySeven = () => {
      const random = new Uint8Array(16);
      random[8] = 0x2f;
      return random;
    };
    expect(uuidv7(0, fortySeven).slice(19, 23)).toBe("af00");
  });

  it("stamps the current time when no time is given", () => {
    vi.useFakeTimers({
      now: new Date("2026-11-01T03:00:00Z"),
      toFake: ["Date"],
    });
    const id = uuidv7(undefined, filled(0));
    const stamp = id.replaceAll("-", "").slice(0, 12);
    expect(Number.parseInt(stamp, 16)).toBe(Date.parse("2026-11-01T03:00:00Z"));
  });

  it("names the refusal of an invalid time", () => {
    expect(() => uuidv7(-1, filled(0))).toThrow("invalid_uuidv7_timestamp");
    expect(() => uuidv7(2 ** 48, filled(0))).toThrow(
      "invalid_uuidv7_timestamp"
    );
  });
});

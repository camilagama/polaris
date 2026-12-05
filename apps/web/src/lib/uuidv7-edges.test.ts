import { describe, expect, it } from "vitest";
import { uuidv7 } from "./uuidv7";

const zeros = () => new Uint8Array(16);

describe("the first instant a UUIDv7 can name", () => {
  it("takes the Unix epoch itself", () => {
    expect(uuidv7(0, zeros)).toBe("00000000-0000-7000-8000-000000000000");
  });

  it("takes the last millisecond that fits in 48 bits", () => {
    expect(uuidv7(2 ** 48 - 1, zeros)).toBe(
      "ffffffff-ffff-7000-8000-000000000000"
    );
  });
});

import { describe, expect, it } from "vitest";
import { expiredBackups, stampInstant } from "./retention.mjs";

const NOW = "20261104T062200Z";

describe("what the backup retention must not delete or read", () => {
  it("never deletes a key that only ends like a daily backup", () => {
    const keep = "daily/20261104T062200Z.tar.age";
    const stranger = "old/daily/20200101T000000Z.tar.age";
    expect(
      expiredBackups({ keep, keys: [keep, stranger], minimum: 1, now: NOW })
    ).toEqual([]);
  });

  it.each([
    ["text before it", `x${NOW}`],
    ["text after it", `${NOW}x`],
    ["a year below 100, which Date reads as 19xx", "00261104T062200Z"],
  ])("is not a stamp with %s", (_name, stamp) => {
    expect(stampInstant(stamp)).toBeNull();
  });
});

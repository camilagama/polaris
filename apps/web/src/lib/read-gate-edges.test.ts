import { describe, expect, it } from "vitest";
import { createReadGate } from "./read-gate";

function gate() {
  const waits: number[] = [];
  const created = createReadGate({
    now: () => 0,
    schedule: (_callback, delayMs) => {
      waits.push(delayMs);
      return () => undefined;
    },
  });
  return { gate: created, waits };
}

describe("the edges of the read gate", () => {
  it("opens the breaker when 11 of the last 20 calls died, counting the oldest", () => {
    const { gate: readGate } = gate();
    readGate.record(true);
    for (let call = 0; call < 9; call += 1) {
      readGate.record(false);
    }
    for (let call = 0; call < 9; call += 1) {
      readGate.record(true);
    }
    expect(readGate.breakerOpen()).toBe(false);
    readGate.record(true);
    expect(readGate.breakerOpen()).toBe(true);
  });

  it("sets no timer to wake an empty line when the reads are paused", () => {
    const { gate: readGate, waits } = gate();
    readGate.pause(1000);
    expect(waits).toEqual([]);
  });
});

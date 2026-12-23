import { describe, expect, it } from "vitest";
import { redactText } from "./redaction";

describe("the time of redaction next to the cut", () => {
  // the longest runs the patterns still read with their "@": from 4096 letters on, the cut drops the text
  it("finishes in a bounded time on repeated letters followed by @", () => {
    const hostile = [4092, 4093, 4094, 4095].map(
      (letters) => `${"x".repeat(letters)}@`
    );
    const started = performance.now();

    for (let round = 0; round < 25; round += 1) {
      for (const text of hostile) {
        redactText(text);
      }
    }

    // generous: the point is milliseconds, not the seconds a pattern that backtracks would take
    expect(performance.now() - started).toBeLessThan(1500);
  });
});

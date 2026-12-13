import { describe, expect, it } from "vitest";
import { RETRY_TEXT } from "./retry-text";

describe("RETRY_TEXT", () => {
  it("is the phrase of the button that repeats a read, byte by byte", () => {
    expect(RETRY_TEXT).toBe("Tentar novamente");
  });
});

import { describe, expect, it } from "vitest";
import { inspectWooviWebhook, readWooviWebhook } from "./webhook";

const body = (event: string) => JSON.stringify({ event });

describe("the name of an event of a Woovi webhook", () => {
  it("is accepted with 64 characters, the longest the pattern allows", () => {
    const event = "A".repeat(64);
    expect(readWooviWebhook(body(event))).toEqual({
      eventType: event,
      logId: null,
      resourceId: null,
    });
  });

  it("is refused with 65 characters, and the log gets no name of it", () => {
    expect(inspectWooviWebhook(body("A".repeat(65)))).toEqual({
      envelope: null,
      refusedFactEvent: null,
    });
  });

  it.each([
    ["an underscore", "_PIX_AUTOMATIC_APPROVED"],
    ["a colon", ":PIX_AUTOMATIC_APPROVED"],
    ["a digit", "1PIX_AUTOMATIC_APPROVED"],
  ])("is refused when it starts with %s", (_name, event) => {
    expect(readWooviWebhook(body(event))).toBeNull();
  });

  it("accepts a colon after the first letter, as in OPENPIX:DISPUTE_CREATED", () => {
    expect(readWooviWebhook(body("OPENPIX:DISPUTE_CREATED"))).toEqual({
      eventType: "OPENPIX:DISPUTE_CREATED",
      logId: null,
      resourceId: null,
    });
  });
});

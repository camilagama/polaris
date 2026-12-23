import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { configureLogging, type LogFields, logger } from "./logger";

type Spy = ReturnType<typeof vi.spyOn>;

function lastEvent(spy: Spy): Record<string, unknown> {
  return spy.mock.calls.at(-1)?.[0] as Record<string, unknown>;
}

let info: Spy;

beforeEach(() => {
  info = vi.spyOn(console, "info").mockImplementation(() => undefined);
  configureLogging({ service: "polaris-test" });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("a key that evlog owns, forged by a cast", () => {
  it.each([
    "ai",
    "audit",
    "commitHash",
    "environment",
    "event",
    "ignoredFields",
    "level",
    "region",
    "service",
    "timestamp",
    "version",
  ])("%s is left out and named in ignoredFields", (key) => {
    logger.info("real_event", { [key]: "forged" } as unknown as LogFields);

    const event = lastEvent(info);
    expect(event.ignoredFields).toEqual([key]);
    expect(event[key]).not.toBe("forged");
  });
});

describe("an event with nothing to leave out", () => {
  it("has no ignoredFields", () => {
    logger.info("clean", { removed: 1 });

    expect("ignoredFields" in lastEvent(info)).toBe(false);
  });
});

describe("a field named `__proto__`", () => {
  it("leaves with the event", () => {
    logger.info("proto", JSON.parse('{"__proto__": "valor"}') as LogFields);

    expect(
      Object.getOwnPropertyDescriptor(lastEvent(info), "__proto__")?.value
    ).toBe("valor");
  });
});

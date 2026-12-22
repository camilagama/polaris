import { describe, expect, it } from "vitest";
import {
  assertOutboxCommandInput,
  InvalidOutboxCommandError,
  OUTBOX_MAX_PAYLOAD_BYTES,
  type OutboxCommandInput,
} from "./command";

const base: OutboxCommandInput = {
  baseVersion: null,
  commandId: "0199c2d0-0000-7000-8000-000000000001",
  deviceId: "0199c2d0-0000-7000-8000-0000000000d1",
  lease: "lease",
  organizationId: "org-1",
  payload: {},
  type: "sale.confirm",
};

function reasonFor(change: Record<string, unknown>): string | null {
  try {
    assertOutboxCommandInput({ ...base, ...change } as OutboxCommandInput);
  } catch (error) {
    return (error as InvalidOutboxCommandError).reason;
  }
  return null;
}

function nestedObjects(count: number): OutboxCommandInput["payload"] {
  let value: OutboxCommandInput["payload"] = {};
  for (let index = 1; index < count; index += 1) {
    value = { k: value };
  }
  return value;
}

describe("payload_not_json: nesting depth through objects", () => {
  it("accepts 33 nested objects", () => {
    expect(reasonFor({ payload: nestedObjects(33) })).toBeNull();
  });

  it("refuses 34 nested objects with payload_not_json", () => {
    expect(reasonFor({ payload: nestedObjects(34) })).toBe("payload_not_json");
  });

  it("refuses a depth reached by alternating arrays and objects", () => {
    let value: OutboxCommandInput["payload"] = {};
    for (let index = 1; index < 34; index += 1) {
      value = index % 2 === 0 ? { k: value } : [value];
    }
    expect(reasonFor({ payload: value })).toBe("payload_not_json");
  });
});

describe("envelope fields that are not text", () => {
  it.each([
    ["a number", 12_345],
    ["an array of one text", ["org-1"]],
    ["null", null],
  ])("refuses %s as organizationId with organization_id", (_name, value) => {
    expect(reasonFor({ organizationId: value })).toBe("organization_id");
  });

  it.each([
    ["a number", 12_345],
    ["an array of one text", ["lease"]],
    ["null", null],
  ])("refuses %s as lease with lease", (_name, value) => {
    expect(reasonFor({ lease: value })).toBe("lease");
  });

  it.each([
    ["an array that prints like a valid type", ["sale.confirm"]],
    ["a number", 1.5],
    ["null", null],
  ])("refuses %s as type with type", (_name, value) => {
    expect(reasonFor({ type: value })).toBe("type");
  });
});

describe("limits and the error itself", () => {
  it("keeps the payload ceiling at 256 KiB, the number the server derives its body limit from", () => {
    expect(OUTBOX_MAX_PAYLOAD_BYTES).toBe(262_144);
  });

  it("names the error and carries the reason in its message", () => {
    const error = new InvalidOutboxCommandError("lease");

    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("InvalidOutboxCommandError");
    expect(error.reason).toBe("lease");
    expect(error.message).toBe("invalid_outbox_command:lease");
  });
});

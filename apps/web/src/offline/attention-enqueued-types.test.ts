import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PLAN_USAGE_NEUTRAL_COMMAND_TYPES } from "../lib/plan-usage-changes";
import { buildAttention } from "./attention";
import type { OutboxSnapshot } from "./outbox/outbox";

const offline = new URL("./", import.meta.url);
const ENQUEUE_CALL = /\.enqueue\(/;
/** A command type written as a literal, as the modules that enqueue name theirs. */
const TYPE_LITERAL = /"([a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+)"/g;

const enqueuingModules = readdirSync(offline, {
  encoding: "utf8",
  recursive: true,
})
  .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"))
  .map((file) => ({
    file,
    source: readFileSync(new URL(file, offline), "utf8"),
  }))
  .filter(({ source }) => ENQUEUE_CALL.test(source))
  .map(({ file, source }) => ({
    file,
    types: Array.from(
      source.matchAll(TYPE_LITERAL),
      ([, type]) => type as string
    ),
  }));

const enqueuedTypes = [
  ...new Set(enqueuingModules.flatMap(({ types }) => types)),
].sort();

function refused(type: string): OutboxSnapshot {
  const command = {
    commandId: type,
    createdAt: "2026-10-14T12:30:00.000Z",
    payload: {},
    rejection: { at: "2026-10-14T12:30:00.000Z", code: "rejected" },
    status: "rejected",
    type,
  };
  return {
    blockedBy: command,
    commands: [command],
    pending: 0,
    rejected: 1,
    sending: 0,
  } as unknown as OutboxSnapshot;
}

describe("every type the app puts in the queue", () => {
  // a reading of the sources that found nothing would let the test below pass empty
  it("is read from the modules that enqueue", () => {
    expect(enqueuingModules.filter(({ types }) => types.length === 0)).toEqual(
      []
    );
    expect(enqueuedTypes).toEqual(
      expect.arrayContaining([...PLAN_USAGE_NEUTRAL_COMMAND_TYPES])
    );
  });

  it.each(enqueuedTypes)(
    "is listed by Pendências when refused: %s (if not, add it to kindOf)",
    (type) => {
      const summary = buildAttention(refused(type));

      expect(summary.items).toHaveLength(1);
      expect(summary.unlistedRefusals).toBe(0);
    }
  );
});

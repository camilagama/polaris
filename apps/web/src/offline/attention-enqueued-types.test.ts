import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildAttention } from "./attention";
import type { OutboxSnapshot } from "./outbox/outbox";

const SRC = new URL("../", import.meta.url);
const SOURCE_FILE = /(?<!\.test)\.tsx?$/;
const ENQUEUE_CALL = /\.enqueue\(/;
/** A command type written as a literal, as the modules that enqueue name theirs. */
const TYPE_LITERAL = /"([a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+)"/g;
/** A `type:` of an object that names a constant. */
const TYPE_NAME = /\btype: ([A-Za-z_]\w*),/g;

/** The modules of the app that put commands in the queue. */
const QUEUE_MODULES = [
  "offline/customer-create.ts",
  "offline/customer-update.ts",
  "offline/product-create.ts",
  "offline/sale-confirm.ts",
  "offline/stock-commands.ts",
];
/** They call an `enqueue` too, but the labs are not the app and the server ones are streams. */
const NOT_THE_APP_QUEUE = [
  "offline-poc/attention-lab.tsx",
  "offline-poc/logout-lab.tsx",
  "offline-poc/outbox-lab.tsx",
  "server/media-image-pipeline.ts",
  "server/middleware/body-limit.ts",
];

interface Source {
  file: string;
  text: string;
}

function readQueue(sources: readonly Source[]) {
  const enqueuing = sources.filter(
    ({ file, text }) => SOURCE_FILE.test(file) && ENQUEUE_CALL.test(text)
  );
  const app = enqueuing.filter(({ file }) => !NOT_THE_APP_QUEUE.includes(file));
  const types = app.flatMap(({ text }) =>
    Array.from(text.matchAll(TYPE_LITERAL), ([, type]) => type as string)
  );
  return {
    files: enqueuing.map(({ file }) => file).sort(),
    types: [...new Set(types)].sort(),
    // a type named by a constant of another file is one this reading would miss
    unread: app.flatMap(({ file, text }) =>
      Array.from(text.matchAll(TYPE_NAME), ([, name]) => name as string)
        .filter((name) => !text.includes(`const ${name} = "`))
        .map((name) => `${file}: ${name}`)
    ),
  };
}

const queue = readQueue(
  readdirSync(SRC, { encoding: "utf8", recursive: true })
    .filter((file) => SOURCE_FILE.test(file))
    .map((file) => ({ file, text: readFileSync(new URL(file, SRC), "utf8") }))
);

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
  it("is read from every file that enqueues", () => {
    expect(queue.files).toEqual(
      [...QUEUE_MODULES, ...NOT_THE_APP_QUEUE].sort()
    );
    expect(queue.unread).toEqual([]);
  });

  it.each(queue.types)(
    "is listed by Pendências when refused: %s (if not, add it to kindOf)",
    (type) => {
      const summary = buildAttention(refused(type));

      expect(summary.items).toHaveLength(1);
      expect(summary.unlistedRefusals).toBe(0);
    }
  );
});

describe("the reading of what is enqueued", () => {
  it.each(["sales/queue-sale.ts", "offline/runtime/queue-sale.tsx"])(
    "sees a new module that enqueues: %s",
    (file) => {
      const text = 'outbox.enqueue({ type: "sale.cancel" });';

      expect(readQueue([{ file, text }])).toMatchObject({
        files: [file],
        types: ["sale.cancel"],
      });
    }
  );

  it("tells of a type that comes from another file", () => {
    const text =
      'const OWN = "sale.confirm";\noutbox.enqueue({ type: CANCEL, });';

    expect(
      readQueue([{ file: "offline/sale-confirm.ts", text }]).unread
    ).toEqual(["offline/sale-confirm.ts: CANCEL"]);
  });
});

import { EventEmitter } from "node:events";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  pools: [] as { emit: (event: string, value: unknown) => boolean }[],
  query: vi.fn(),
}));

vi.mock("pg", () => ({
  Pool: class extends EventEmitter {
    query = mocks.query;
    constructor() {
      super();
      mocks.pools.push(this);
    }
    end() {
      return Promise.resolve();
    }
  },
}));

const { createActivationNoticeStore, parseActivationNoticeReread } =
  await import("./activation-notice-store");

const NOTICE = "0199f0aa-2b3c-7d4e-8f90-123456789abc";
const ORG = "org_1";
const NOW = new Date("2026-11-12T17:00:00.000Z");
const STILL_OWED = [
  "sent_at IS NULL",
  "failed_at IS NULL",
  "skipped_reason IS NULL",
];

function store() {
  return createActivationNoticeStore("postgres://gate:secret@127.0.0.1:1/none");
}

/** The one statement sent, split where the filter starts: what is written and which row it may reach. */
function sent() {
  expect(mocks.query).toHaveBeenCalledTimes(1);
  const [statement, values] = mocks.query.mock.calls[0] as [string, unknown[]];
  const at = statement.indexOf("WHERE");
  return {
    filter: statement.slice(at),
    head: statement.slice(0, at),
    statement,
    values,
  };
}

function expectOwedNoticeOfTheStore(filter: string) {
  expect(filter).toContain("id = $1::uuid");
  expect(filter).toContain("organization_id = $2");
  for (const condition of STILL_OWED) {
    expect(filter).toContain(condition);
  }
}

beforeEach(() => {
  mocks.pools.length = 0;
  mocks.query.mockReset();
  mocks.query.mockResolvedValue({ rowCount: 1, rows: [] });
});

describe("the notice a store claims", () => {
  it("asks only for a notice of that store that is still owed", async () => {
    await store().claim(NOTICE, ORG);

    const { filter, values } = sent();
    expectOwedNoticeOfTheStore(filter);
    expect(values).toEqual([NOTICE, ORG]);
  });

  it("answers who it is for and when it was first tried", async () => {
    const firstAttemptedAt = new Date("2026-11-11T17:00:00.000Z");
    mocks.query.mockResolvedValue({
      rows: [{ first_attempted_at: firstAttemptedAt, user_id: "user_1" }],
    });

    expect(await store().claim(NOTICE, ORG)).toEqual({
      firstAttemptedAt,
      userId: "user_1",
    });
  });
});

describe("the outcome written on a notice", () => {
  it("keeps the first attempt's instant and moves only the last one", async () => {
    await store().markAttempted(NOTICE, ORG);

    const { filter, head, values } = sent();
    expect(head).toContain(
      "first_attempted_at = COALESCE(first_attempted_at, pg_catalog.clock_timestamp())"
    );
    expect(head).toContain("last_attempted_at = pg_catalog.clock_timestamp()");
    expectOwedNoticeOfTheStore(filter);
    expect(values).toEqual([NOTICE, ORG]);
  });

  it("writes a send as sent", async () => {
    await store().markSent(NOTICE, ORG);

    const { filter, head, values } = sent();
    expect(head).toContain("SET sent_at = pg_catalog.now()");
    expectOwedNoticeOfTheStore(filter);
    expect(values).toEqual([NOTICE, ORG]);
  });

  it("writes a failure as failed, with its code, never as sent", async () => {
    await store().markFailed(NOTICE, ORG, "email_rejected");

    const { filter, head, values } = sent();
    expect(head).toContain("failed_at = pg_catalog.now(), failure_code = $3");
    expect(head).not.toContain("sent_at");
    expectOwedNoticeOfTheStore(filter);
    expect(values).toEqual([NOTICE, ORG, "email_rejected"]);
  });

  it("writes a skip with its reason, never as sent", async () => {
    await store().markSkipped(NOTICE, ORG, "switched_off");

    const { filter, head, values } = sent();
    expect(head).toContain("SET skipped_reason = $3");
    expect(head).not.toContain("sent_at");
    expectOwedNoticeOfTheStore(filter);
    expect(values).toEqual([NOTICE, ORG, "switched_off"]);
  });

  it.each([
    [0, false],
    [1, true],
  ])(
    "says whether a notice was written: %i row(s) is %s",
    async (rowCount, written) => {
      mocks.query.mockResolvedValue({ rowCount, rows: [] });

      expect(await store().markSkipped(NOTICE, ORG, "switched_off")).toBe(
        written
      );
    }
  );
});

describe("the re-read of a notice", () => {
  it("asks the database about that notice of that store at that instant", async () => {
    mocks.query.mockResolvedValue({ rows: [{ answer: null }] });

    expect(await store().stillOwed(NOTICE, ORG, NOW)).toBeNull();

    const { statement, values } = sent();
    expect(statement).toContain("p_organization => $2::text");
    expect(statement).toContain("p_notice => $1::uuid");
    expect(values).toEqual([NOTICE, ORG, "2026-11-12T17:00:00.000Z"]);
  });

  it.each(["a1", "a2", "a3"])("passes on the step %s", (step) => {
    const facts = { hasProduct: true, step, store: "X" };
    expect(parseActivationNoticeReread(facts)).toEqual(facts);
  });
});

describe("the store's connection", () => {
  it("does not let an error of an idle connection bring the Worker down", () => {
    store();
    const [pool] = mocks.pools;

    expect(() =>
      pool?.emit("error", new Error("connection terminated"))
    ).not.toThrow();
  });
});

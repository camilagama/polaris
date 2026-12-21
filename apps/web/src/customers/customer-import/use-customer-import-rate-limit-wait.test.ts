import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CustomerImportRow } from "./customer-import-model";
import {
  createCustomerRun,
  runCustomerImport,
  type SendRow,
} from "./use-customer-import";

const orpc = vi.hoisted(() => ({
  create: vi.fn(),
  findPossibleDuplicates: vi.fn(),
}));

vi.mock("../../lib/orpc", () => ({
  orpcClient: {
    customer: {
      create: orpc.create,
      findPossibleDuplicates: orpc.findPossibleDuplicates,
    },
  },
}));

const RATE_LIMIT_WAITS = [1000, 60_000, 120_000];

function rowsOf(count: number): CustomerImportRow[] {
  return Array.from({ length: count }, (_, index) => ({
    profile: {
      email: `c${index}@x.com`,
      name: `Cliente ${index}`,
      notes: null,
      phone: `11${String(index).padStart(9, "0")}`,
    },
    rowNumber: index + 2,
    source: {
      email: `c${index}@x.com`,
      name: `Cliente ${index}`,
      notes: "",
      phone: `11${String(index).padStart(9, "0")}`,
    },
  }));
}

function fakeClock() {
  const state = { at: 1_000_000, waits: [] as number[] };
  return {
    now: () => state.at,
    state,
    wait: (ms: number) => {
      state.waits.push(ms);
      state.at += ms;
      return Promise.resolve();
    },
  };
}

class RpcFailure extends Error {
  readonly code: string;
  constructor(code: string, message = code) {
    super(message);
    this.code = code;
  }
}

function refusingTimes(refusals: number): SendRow {
  let calls = 0;
  return () => {
    calls += 1;
    return calls <= refusals
      ? Promise.reject(new RpcFailure("TOO_MANY_REQUESTS"))
      : Promise.resolve({ kind: "created" });
  };
}

beforeEach(() => {
  orpc.create.mockReset();
  orpc.findPossibleDuplicates.mockReset();
});

describe("the wait after a 429 in the customer import", () => {
  it("never answers right away and never waits longer than twice the window", async () => {
    const clock = fakeClock();
    const asked = [0, 3_600_000];
    const stop = await runCustomerImport(
      createCustomerRun(rowsOf(1), "server"),
      {
        ...clock,
        retryAfterMs: () => asked.shift() ?? null,
        send: refusingTimes(2),
      }
    );
    expect(stop).toEqual({ kind: "done" });
    expect(
      clock.state.waits.filter((ms) => RATE_LIMIT_WAITS.includes(ms))
    ).toEqual([1000, 120_000]);
  });

  it("waits a minute when the server did not say how long", async () => {
    const clock = fakeClock();
    const stop = await runCustomerImport(
      createCustomerRun(rowsOf(1), "server"),
      {
        ...clock,
        retryAfterMs: () => null,
        send: refusingTimes(1),
      }
    );
    expect(stop).toEqual({ kind: "done" });
    expect(
      clock.state.waits.filter((ms) => RATE_LIMIT_WAITS.includes(ms))
    ).toEqual([60_000]);
  });
});

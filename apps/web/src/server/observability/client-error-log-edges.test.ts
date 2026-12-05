import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CLIENT_ERROR_SIGNATURE_IDLE_MINUTES,
  createClientErrorLog,
} from "./client-error-log";

const MINUTE_MS = 60_000;
const START = Date.UTC(2026, 9, 28, 12, 0, 10);
const FIELDS = { kind: "error", routeId: "home" } as const;

function setup() {
  const spies = (["error", "info", "log", "warn"] as const).map((method) =>
    vi.spyOn(console, method).mockImplementation(() => undefined)
  );
  const clock = { now: START };
  const log = createClientErrorLog(() => clock.now);
  const advance = (minutes = 1) => {
    clock.now += minutes * MINUTE_MS;
  };
  const lines = (event: string) =>
    spies
      .flatMap((spy) =>
        spy.mock.calls.map(([entry]) => entry as Record<string, unknown>)
      )
      .filter((line) => line.event === event);
  return { advance, lines, log };
}

describe("the edges of the budget of the log of errors of the browser", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("keeps a signature that was idle for exactly the window", () => {
    const { advance, lines, log } = setup();
    log.accepted("sig", FIELDS);
    advance(CLIENT_ERROR_SIGNATURE_IDLE_MINUTES);
    log.accepted("sig", FIELDS);
    // idle for the whole window: still the same signature, so its second report is a repeat, not a first line
    expect(lines("client_error")).toHaveLength(1);
  });

  it("lets the counts of a minute take 15 lines, and counts the 16th in client_error_dropped", () => {
    const { advance, lines, log } = setup();
    for (let index = 0; index < 16; index += 1) {
      log.accepted(`sig-${index}`, FIELDS);
      log.accepted(`sig-${index}`, FIELDS);
    }
    advance();
    log.refused("bad_request");

    expect(lines("client_error_count")).toHaveLength(15);
    expect(lines("client_error_dropped")).toEqual([
      expect.objectContaining({ count: 1 }),
    ]);
  });

  it("writes no client_error_refused line for a minute with no refusal", () => {
    const { advance, lines, log } = setup();
    log.accepted("sig", FIELDS);
    advance();
    log.accepted("other", FIELDS);

    expect(lines("client_error")).toHaveLength(2);
    expect(lines("client_error_refused")).toEqual([]);
  });
});

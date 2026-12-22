import { afterEach, describe, expect, it, vi } from "vitest";
import { createClientErrorLog } from "./client-error-log";

const MINUTE_MS = 60_000;
const START = Date.UTC(2026, 9, 28, 12, 0, 10);
const FIELDS = { kind: "error", routeId: "home" } as const;

function setup() {
  const spies = [
    vi.spyOn(console, "error"),
    vi.spyOn(console, "info"),
    vi.spyOn(console, "log"),
    vi.spyOn(console, "warn"),
  ].map((spy) => spy.mockImplementation(() => undefined));
  const clock = { now: START };
  const log = createClientErrorLog(() => clock.now);
  return {
    advance: (minutes = 1) => {
      clock.now += minutes * MINUTE_MS;
    },
    lines: (event: string) =>
      spies
        .flatMap((spy) =>
          spy.mock.calls.map(([entry]) => entry as Record<string, unknown>)
        )
        .filter((line) => line.event === event),
    log,
  };
}

describe("the minutes of the log of the reports of errors of the browser", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("adds up the repeats of the signatures that did not fit in the count lines of the minute", () => {
    const { advance, lines, log } = setup();
    for (let index = 0; index < 17; index += 1) {
      log.accepted(`sig-${index}`, FIELDS);
      log.accepted(`sig-${index}`, FIELDS);
    }
    log.accepted("sig-15", FIELDS);
    log.accepted("sig-15", FIELDS);
    log.accepted("sig-16", FIELDS);
    expect(lines("client_error")).toHaveLength(17);

    advance();
    log.refused("bad_request");

    expect(lines("client_error_count")).toHaveLength(15);
    expect(lines("client_error_dropped")).toEqual([
      expect.objectContaining({ count: 5 }),
    ]);
  });

  it("reports the redaction net discards of a minute once, not again in the minutes after", () => {
    const { advance, lines, log } = setup();
    log.piiSuspected();
    log.piiSuspected();

    advance();
    log.refused("bad_request");
    expect(lines("client_error_pii_suspected")).toEqual([
      expect.objectContaining({ count: 2 }),
    ]);

    advance();
    log.refused("bad_request");
    expect(lines("client_error_pii_suspected")).toHaveLength(1);
  });

  it("keeps a signature in memory for 30 minutes without a report: a repeat is only a count", () => {
    const { advance, lines, log } = setup();
    log.accepted("sig-a", FIELDS);

    advance(30);
    log.accepted("sig-a", FIELDS);

    expect(lines("client_error")).toHaveLength(1);
  });

  it("forgets a signature after 31 minutes without a report: its next report is a first line again", () => {
    const { advance, lines, log } = setup();
    log.accepted("sig-a", FIELDS);

    advance(31);
    log.accepted("sig-a", FIELDS);

    expect(lines("client_error")).toHaveLength(2);
  });
});

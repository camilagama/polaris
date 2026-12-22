import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  FRESH_SESSION_MAX_AGE_MILLISECONDS,
  isSessionFresh,
  isSessionPastAbsoluteExpiration,
  SESSION_IDLE_TTL_SECONDS,
} from "./session-policy";

const NOW = new Date("2026-11-19T12:00:00.000Z");
const NOW_MILLISECONDS = NOW.getTime();
const DAY_MILLISECONDS = 24 * 60 * 60 * 1000;
const ABSOLUTE_MILLISECONDS = 30 * DAY_MILLISECONDS;

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("the idle window of a session", () => {
  it("is seven days", () => {
    expect(SESSION_IDLE_TTL_SECONDS).toBe(7 * 24 * 60 * 60);
  });
});

describe("isSessionPastAbsoluteExpiration", () => {
  const signedInAgo = (milliseconds: number) =>
    new Date(NOW_MILLISECONDS - milliseconds);

  it("keeps a session one millisecond short of 30 days", () => {
    expect(
      isSessionPastAbsoluteExpiration(
        signedInAgo(ABSOLUTE_MILLISECONDS - 1),
        NOW_MILLISECONDS
      )
    ).toBe(false);
  });

  it("ends a session at exactly 30 days", () => {
    expect(
      isSessionPastAbsoluteExpiration(
        signedInAgo(ABSOLUTE_MILLISECONDS),
        NOW_MILLISECONDS
      )
    ).toBe(true);
  });

  it("keeps a session signed in today and one signed in 29 days ago", () => {
    expect(
      isSessionPastAbsoluteExpiration(signedInAgo(0), NOW_MILLISECONDS)
    ).toBe(false);
    expect(
      isSessionPastAbsoluteExpiration(
        signedInAgo(29 * DAY_MILLISECONDS),
        NOW_MILLISECONDS
      )
    ).toBe(false);
  });

  it("reads the creation time written as an ISO string", () => {
    expect(
      isSessionPastAbsoluteExpiration(
        signedInAgo(ABSOLUTE_MILLISECONDS - 1).toISOString(),
        NOW_MILLISECONDS
      )
    ).toBe(false);
    expect(
      isSessionPastAbsoluteExpiration(
        signedInAgo(ABSOLUTE_MILLISECONDS).toISOString(),
        NOW_MILLISECONDS
      )
    ).toBe(true);
  });

  it("counts an unreadable creation time as expired", () => {
    expect(
      isSessionPastAbsoluteExpiration("not a date", NOW_MILLISECONDS)
    ).toBe(true);
    expect(
      isSessionPastAbsoluteExpiration(new Date(Number.NaN), NOW_MILLISECONDS)
    ).toBe(true);
  });

  it("measures from the clock when no instant is given", () => {
    expect(isSessionPastAbsoluteExpiration(signedInAgo(DAY_MILLISECONDS))).toBe(
      false
    );
    expect(
      isSessionPastAbsoluteExpiration(signedInAgo(ABSOLUTE_MILLISECONDS))
    ).toBe(true);
  });
});

describe("isSessionFresh without an instant", () => {
  it("measures from the clock", () => {
    expect(isSessionFresh(NOW)).toBe(true);
    expect(
      isSessionFresh(
        new Date(NOW_MILLISECONDS - FRESH_SESSION_MAX_AGE_MILLISECONDS)
      )
    ).toBe(false);
  });
});

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { run } from "./client-error-sentinel.mjs";

const NOW = Date.parse("2026-10-28T15:00:00Z");
const RELEASE = "a1b2c3d4e5f6";
const PREVIOUS = "0f9e8d7c6b5a";
const OLD = "deadbeef0000";
const ACCOUNT = "0123456789abcdef0123456789abcdef";
const TOKEN = "token-falso-de-teste";
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const HEADER =
  "fingerprint,first_seen_utc,release,announced_utc,last_wake_utc,buckets";

const fingerprint = (n) => n.toString(16).padStart(16, "0");

const errorAt = (n, ms, release = RELEASE) => ({
  event: "client_error",
  fingerprint: fingerprint(n),
  kind: "rpc",
  release,
  timestamp: ms,
});

const countAt = (n, ms, count) => ({
  count,
  event: "client_error_count",
  fingerprint: fingerprint(n),
  minute: new Date(Math.floor(ms / MINUTE) * MINUTE).toISOString(),
  timestamp: ms,
});

const fakeApi = (lines) => ({
  fetchImpl: (_url, init) => {
    const name = JSON.parse(init.body).parameters.filters.find(
      (filter) => filter.key === "event"
    ).value;
    const events = lines
      .filter((line) => line.event === name)
      .map(({ timestamp, ...source }) => ({ source, timestamp }));
    return Promise.resolve({
      json: () => Promise.resolve({ result: { events: { events } } }),
      status: 200,
    });
  },
});

let dir;
let seen;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "sentinel-edges-"));
  seen = join(dir, "vistos.csv");
});

afterEach(() => {
  rmSync(dir, { force: true, recursive: true });
});

const execute = (lines, { extra = [], now = NOW } = {}) =>
  run({
    argv: [
      "--release",
      RELEASE,
      "--prev-release",
      PREVIOUS,
      "--service",
      "polaris-web-staging",
      "--seen",
      seen,
      ...extra,
    ],
    env: { CLOUDFLARE_ACCOUNT_ID: ACCOUNT, CLOUDFLARE_API_TOKEN: TOKEN },
    fetchImpl: fakeApi(lines).fetchImpl,
    now,
  });

/** One announced signature (woke on an earlier day) with the given minute buckets. */
const announcedWith = (buckets) =>
  writeFileSync(
    seen,
    `${HEADER}\n${fingerprint(1)},2026-10-20T10:00:00.000Z,${RELEASE},2026-10-20T10:00:00.000Z,2026-10-21T10:00:00.000Z,${buckets}\n`
  );

const stateText = () => readFileSync(seen, "utf8");

const kept = (n) => {
  const row = stateText()
    .split("\n")
    .find((line) => line.startsWith(`${fingerprint(n)},`));
  if (row === undefined) {
    return 0;
  }
  return row
    .split(",")[5]
    .split("|")
    .filter(Boolean)
    .reduce((sum, pair) => sum + Number(pair.split("~")[1]), 0);
};

describe("the hour of an announced signature", () => {
  it("a minute that ended exactly one hour ago is out, and one that is still running at that instant is in", async () => {
    announcedWith("2026-10-28T13:59~20|2026-10-28T14:30~1");
    const out = await execute([]);
    expect(out.code).toBe(0);
    expect(out.output.wake).toBe(false);

    announcedWith("2026-10-28T14:00~20|2026-10-28T14:30~1");
    const inside = await execute([]);
    expect(inside.output.wake).toBe(true);
    expect(inside.output.signatures[0]).toMatchObject({
      events1h: 21,
      reason: "spike",
    });
  });

  it("3 events in 24 hours is enough to wake: the silence is below 3", async () => {
    announcedWith("2026-10-28T14:40~3");
    const { output } = await execute([], {
      extra: ["--spike-per-hour", "1"],
    });
    expect(output.wake).toBe(true);
    expect(output.signatures[0]).toMatchObject({
      events24h: 3,
      reason: "spike",
    });
  });
});

describe("the 10 minutes of a new signature", () => {
  it("4 events in one minute and 1 exactly 10 minutes later are not 5 in 10 minutes", async () => {
    const lines = [
      ...Array.from({ length: 4 }, () => errorAt(1, NOW - 20 * MINUTE)),
      errorAt(1, NOW - 10 * MINUTE),
    ];
    const { output } = await execute(lines);
    expect(output.wake).toBe(false);
    expect(output.newSignatures).toBe(1);
  });

  it("the same 5 with the last one 9 minutes later are 5 in 10 minutes", async () => {
    const lines = [
      ...Array.from({ length: 4 }, () => errorAt(1, NOW - 20 * MINUTE)),
      errorAt(1, NOW - 11 * MINUTE),
    ];
    const { output } = await execute(lines);
    expect(output.wake).toBe(true);
    expect(output.signatures[0].peak10m).toBe(5);
  });
});

describe("the day that the state file keeps", () => {
  it("forgets the minute that ended exactly 24 hours ago and keeps the one that is running at that instant", async () => {
    announcedWith("2026-10-27T14:59~4|2026-10-27T15:00~4");
    await execute([]);
    expect(stateText()).not.toContain("2026-10-27T14:59");
    expect(stateText()).toContain("2026-10-27T15:00~4");
  });

  it("counts a line that is exactly 24 hours old, and not one that is a millisecond older", async () => {
    await execute([errorAt(1, NOW - DAY)]);
    expect(kept(1)).toBe(1);
    rmSync(seen);
    const { output } = await execute([errorAt(1, NOW - DAY - 1, OLD)]);
    expect(output.ignoredOtherRelease).toBe(0);
    expect(kept(1)).toBe(0);
  });

  it("a line older than a day is not counted as muted or as another release", async () => {
    writeFileSync(join(dir, "mute.txt"), `${fingerprint(1)}\n`);
    const lines = [
      errorAt(1, NOW - DAY - MINUTE),
      errorAt(2, NOW - DAY - MINUTE, OLD),
    ];
    const { output } = await execute(lines, {
      extra: ["--mute", join(dir, "mute.txt")],
    });
    expect(output).toMatchObject({ ignoredOtherRelease: 0, muted: 0 });
  });

  it("a line dated at the very instant of the run is counted", async () => {
    const lines = Array.from({ length: 5 }, () => errorAt(1, NOW));
    const { output } = await execute(lines);
    expect(output.wake).toBe(true);
    expect(output.signatures[0].events24h).toBe(5);
  });
});

describe("the lines that the next run reads again", () => {
  const MARK = NOW - 3 * MINUTE;

  it("a different line at the same millisecond as the watermark is not lost", async () => {
    const first = [errorAt(1, NOW - 6 * MINUTE), countAt(1, MARK, 2)];
    await execute(first);
    expect(kept(1)).toBe(3);
    await execute([...first, countAt(1, MARK, 4)], { now: NOW + MINUTE });
    expect(kept(1)).toBe(7);
  });

  it("a line of the same minute and count that came after the watermark is counted, whatever the order of the answer", async () => {
    const early = countAt(1, NOW - 170_000, 3);
    const late = countAt(1, NOW - 140_000, 3);
    await execute([errorAt(1, NOW - 6 * MINUTE), early]);
    expect(kept(1)).toBe(4);
    await execute([errorAt(1, NOW - 6 * MINUTE), late, early], {
      now: NOW + MINUTE,
    });
    expect(kept(1)).toBe(7);
  });

  it("a fourth identical line is counted once the first three were read", async () => {
    const twin = countAt(1, MARK, 2);
    const lines = [errorAt(1, NOW - 6 * MINUTE), twin, twin, twin];
    await execute(lines);
    expect(kept(1)).toBe(7);
    await execute([...lines, twin], { now: NOW + MINUTE });
    expect(kept(1)).toBe(9);
  });

  it("an empty answer in between does not make the next run count the same lines again", async () => {
    const twin = countAt(1, MARK, 2);
    const lines = [errorAt(1, NOW - 6 * MINUTE), twin, twin];
    await execute(lines);
    expect(kept(1)).toBe(5);
    await execute([], { now: NOW + MINUTE });
    await execute(lines, { now: NOW + 2 * MINUTE });
    expect(kept(1)).toBe(5);
  });

  it("the ties of an older watermark are dropped when the watermark moves on", async () => {
    const early = countAt(1, NOW - 170_000, 3);
    const late = countAt(1, NOW - 140_000, 3);
    await execute([errorAt(1, NOW - 6 * MINUTE), early, early]);
    expect(kept(1)).toBe(7);
    await execute([errorAt(1, NOW - 6 * MINUTE), early, early, late], {
      now: NOW + MINUTE,
    });
    expect(kept(1)).toBe(10);
    await execute([errorAt(1, NOW - 6 * MINUTE), early, early, late, late], {
      now: NOW + 2 * MINUTE,
    });
    expect(kept(1)).toBe(13);
  });
});

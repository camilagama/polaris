import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { localDate, periodLabel, rangeLabel } from "./calendar";
import { beginAttemptInstant, testNow } from "./test-instant";

const ZONE = "America/Sao_Paulo";
const OUTSIDE_AN_ATTEMPT = /outside a test attempt/;

const INSTANTS = [
  {
    day: "2026-12-03",
    iso: "2026-12-03T15:00:00Z",
    label: "midday of São Paulo",
  },
  {
    day: "2026-12-03",
    iso: "2026-12-03T03:01:00Z",
    label: "just after 00:00 of São Paulo",
  },
  {
    day: "2026-12-02",
    iso: "2026-12-03T00:01:00Z",
    label: "just after 00:00 UTC (21:00 of São Paulo)",
  },
] as const;

describe("the instant a journey calls now", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("refuses to answer outside a test attempt", () => {
    vi.resetModules();
    return import("./test-instant").then((fresh) => {
      expect(() => fresh.testNow()).toThrow(OUTSIDE_AN_ATTEMPT);
    });
  });

  it("is the instant the attempt began, whatever the setup captured", () => {
    expect(beginAttemptInstant(123)).toBe(123);
    expect(testNow()).toBe(123);
  });

  it.each(INSTANTS)(
    "gives the store's today of the real clock at $label, not the day of a setup that ran before midnight",
    ({ iso, day }) => {
      vi.useFakeTimers({ now: Date.parse(iso), toFake: ["Date"] });
      beginAttemptInstant();
      expect(localDate(testNow(), ZONE)).toBe(day);
      const month = `${day.slice(0, 7)}-01`;
      expect(rangeLabel(month, day)).toBe(periodLabel(month, day, day));
    }
  );

  it("is a day behind the server for a setup captured just before midnight of São Paulo (the failure of the main)", () => {
    const setup = Date.parse("2026-12-03T02:53:18.892Z");
    const journeyStart = Date.parse("2026-12-03T03:01:30Z");
    expect(localDate(setup, ZONE)).toBe("2026-12-02");
    vi.useFakeTimers({ now: journeyStart, toFake: ["Date"] });
    beginAttemptInstant();
    expect(localDate(testNow(), ZONE)).toBe("2026-12-03");
  });
});

function sources(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      return entry.name === "node_modules" ? [] : sources(path);
    }
    return entry.name.endsWith(".ts") ? [path] : [];
  });
}

const SETUP_INSTANT_READS = /\brunT0\b|\bE2E_T0\b/;
const MAY_READ_SETUP_INSTANT = [
  "fixtures.ts",
  "global-setup.ts",
  "harness/relogio-retry.e2e.ts",
  "test-instant.test.ts",
];

function setupInstantReaders(files: Record<string, string>): string[] {
  return Object.entries(files)
    .filter(
      ([path, text]) =>
        !MAY_READ_SETUP_INSTANT.includes(path) && SETUP_INSTANT_READS.test(text)
    )
    .map(([path]) => path)
    .sort();
}

describe("who may read the instant of the run", () => {
  it("no journey, page or helper reads the setup's instant: they read testNow", () => {
    const root = import.meta.dirname;
    const files = Object.fromEntries(
      sources(root).map((file) => [
        relative(root, file),
        readFileSync(file, "utf8"),
      ])
    );
    expect(
      Object.keys(files).filter((path) => path.startsWith("jornadas/")).length
    ).toBeGreaterThan(20);
    expect(setupInstantReaders(files)).toEqual([]);
  });

  it("catches each way of reading it that the allowed files do not", () => {
    expect(
      setupInstantReaders({
        "fixtures.ts": "runT0()",
        "jornadas/a.e2e.ts": "const t = runT0();",
        "jornadas/b.e2e.ts": "Number(process.env.E2E_T0)",
        "jornadas/c.e2e.ts": "import { runT0 } from '../fixtures';",
        "jornadas/d.e2e.ts": "testNow()",
        "pages/e.ts": "process.env['E2E_T0']",
      })
    ).toEqual([
      "jornadas/a.e2e.ts",
      "jornadas/b.e2e.ts",
      "jornadas/c.e2e.ts",
      "pages/e.ts",
    ]);
  });
});

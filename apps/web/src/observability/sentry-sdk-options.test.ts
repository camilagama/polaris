import { describe, expect, it } from "vitest";
import { sentryOptions } from "./sentry-sdk";

/** A made-up DSN: the key is invented and the project does not exist. */
const FAKE_DSN = "https://chavefalsa@o1.ingest.sentry.io/1";
const SHA = "9b3d37ed5c223fba78109e32e9196bb294b35358";
const validEnv = {
  VITE_SENTRY_DSN: FAKE_DSN,
  VITE_SENTRY_ENVIRONMENT: "staging",
};

const releaseOf = (release: string) =>
  sentryOptions({ ...validEnv, VITE_SENTRY_RELEASE: release })?.release;

describe("errors raised by a browser extension", () => {
  const denied = (url: string) => {
    const patterns = sentryOptions(validEnv)?.denyUrls ?? [];
    return patterns.some((pattern) => new RegExp(pattern).test(url));
  };

  it.each([
    "chrome-extension://abcdef/content.js",
    "moz-extension://abcdef/content.js",
  ])("are not reported: %s", (url) => {
    expect(denied(url)).toBe(true);
  });

  it("leaves the files of the app reportable", () => {
    expect(denied("https://app.example/assets/index-A1.js")).toBe(false);
  });
});

describe("the release of a report", () => {
  it.each([
    ["a short SHA", "9b3d37e", "9b3d37e"],
    ["a full SHA", SHA, SHA],
    ["a SHA in capitals", SHA.toUpperCase(), SHA],
    ["a SHA with a line break", `${SHA}\n`, SHA],
  ])("is the commit for %s", (_name, value, sent) => {
    expect(releaseOf(value)).toBe(sent);
  });

  it.each([
    ["shorter than a short SHA", "9b3d37"],
    ["longer than a full SHA", `${SHA}a`],
    ["prefixed", "v9b3d37ed5c"],
    ["suffixed", "9b3d37ed5c-dirty"],
  ])("is left out for a value %s", (_name, value) => {
    expect(releaseOf(value)).toBeUndefined();
  });
});

describe("build variables with spaces around them", () => {
  it("reach the SDK without the spaces", () => {
    expect(
      sentryOptions({
        VITE_SENTRY_DSN: ` ${FAKE_DSN}\n`,
        VITE_SENTRY_ENVIRONMENT: " staging\n",
      })
    ).toMatchObject({ dsn: FAKE_DSN, environment: "staging" });
  });
});

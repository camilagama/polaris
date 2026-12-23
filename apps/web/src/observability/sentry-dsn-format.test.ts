import { describe, expect, it } from "vitest";
import { sentryEnabled, sentryIngestOrigin } from "./sentry-dsn";

/** Fake values: the key is made up and the project does not exist. */
const FAKE_DSN = "https://chavefalsa@o1.ingest.sentry.io/1";

describe("a DSN close to the accepted shape", () => {
  it.each([
    "https://chavefalsa@x.o1.ingest.sentry.io/1",
    "https://chavefalsa@o.ingest.sentry.io/1",
    "https://chavefalsa@o1.ingest.a.b.sentry.io/1",
    "https://chavefalsa@o1.ingest.sentry.io/projeto/1",
    "https://chavefalsa@o1.ingest.sentry.io/1abc",
  ])("opens no origin for %s", (value) => {
    expect(sentryIngestOrigin(value)).toBeNull();
  });
});

describe("build variables with spaces around them", () => {
  it("still turn the reporter on", () => {
    expect(
      sentryEnabled({
        VITE_SENTRY_DSN: ` ${FAKE_DSN}\n`,
        VITE_SENTRY_ENVIRONMENT: " staging\n",
      })
    ).toBe(true);
  });
});

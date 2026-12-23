import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@sentry/react", () => ({
  breadcrumbsIntegration: vi.fn(),
  captureReactException: vi.fn(),
  init: vi.fn(),
}));

/** A made-up DSN: the key is invented and the project does not exist. */
const validEnv = {
  VITE_SENTRY_DSN: "https://chavefalsa@o1.ingest.sentry.io/1",
  VITE_SENTRY_ENVIRONMENT: "staging",
};

async function freshModule() {
  vi.resetModules();
  return await import("./sentry");
}

beforeEach(() => {
  vi.clearAllMocks();
});

// the client error report asks this to choose where an error goes: to Sentry or to the app's own endpoint
describe("sentryActive", () => {
  it("is false before the SDK starts and stays false in a build without a DSN", async () => {
    const { initSentry, sentryActive } = await freshModule();

    expect(sentryActive()).toBe(false);
    await initSentry({});

    expect(sentryActive()).toBe(false);
  });

  it("is true once the SDK started", async () => {
    const { initSentry, sentryActive } = await freshModule();

    await initSentry(validEnv);

    expect(sentryActive()).toBe(true);
  });
});

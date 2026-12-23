import { describe, expect, it, vi } from "vitest";
import { initSentry } from "./sentry";

const { chunkLoaded } = vi.hoisted(() => ({ chunkLoaded: vi.fn() }));

// the factory runs when the module is first imported, so it stands for the download of the SDK's chunk
vi.mock("./sentry-sdk", () => {
  chunkLoaded();
  return { startSentry: () => true };
});

describe("the SDK's chunk", () => {
  it("is only fetched by a build that reports errors", async () => {
    await initSentry({});

    expect(chunkLoaded).not.toHaveBeenCalled();

    // a made-up DSN: it shows that the count above does see the import
    await initSentry({
      VITE_SENTRY_DSN: "https://chavefalsa@o1.ingest.sentry.io/1",
      VITE_SENTRY_ENVIRONMENT: "staging",
    });

    expect(chunkLoaded).toHaveBeenCalledTimes(1);
  });
});

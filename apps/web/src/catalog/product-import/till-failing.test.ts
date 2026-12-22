import { afterEach, describe, expect, it, vi } from "vitest";
import { browserConnection } from "../../lib/browser-connection";
import type { OfflineRuntime } from "../../offline/runtime/offline-runtime";
import { tillFailing } from "./till-failing";

interface Till {
  pending?: number;
  quiet?: boolean;
  reason?: string | null;
  sending?: number;
}

function runtimeOf({
  pending = 0,
  quiet = false,
  reason = null,
  sending = 0,
}: Till): OfflineRuntime {
  return {
    getSnapshot: () => ({ counts: { pending, sending }, reason }),
    retriesQuietly: () => quiet,
  } as unknown as OfflineRuntime;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("tillFailing: the import waits while the tab's own sales cannot go", () => {
  it("is calm with no runtime and a server that answers", () => {
    vi.spyOn(browserConnection, "isServerFailing").mockReturnValue(false);

    expect(tillFailing(null)).toBe(false);
  });

  it("is failing while the server's reads are dying, with or without a runtime", () => {
    vi.spyOn(browserConnection, "isServerFailing").mockReturnValue(true);

    expect(tillFailing(null)).toBe(true);
    expect(tillFailing(runtimeOf({}))).toBe(true);
  });

  it("is failing when sales wait and the server is busy", () => {
    vi.spyOn(browserConnection, "isServerFailing").mockReturnValue(false);

    expect(tillFailing(runtimeOf({ pending: 1, reason: "server_busy" }))).toBe(
      true
    );
  });

  it("counts the sales being sent as waiting, besides the pending ones", () => {
    vi.spyOn(browserConnection, "isServerFailing").mockReturnValue(false);

    expect(tillFailing(runtimeOf({ reason: "server_busy", sending: 2 }))).toBe(
      true
    );
  });

  it("is failing when sales wait and the sync is retrying quietly", () => {
    vi.spyOn(browserConnection, "isServerFailing").mockReturnValue(false);

    expect(tillFailing(runtimeOf({ pending: 1, quiet: true }))).toBe(true);
  });

  it("is calm when nothing waits, even if the server is busy or the sync retries", () => {
    vi.spyOn(browserConnection, "isServerFailing").mockReturnValue(false);

    expect(tillFailing(runtimeOf({ quiet: true, reason: "server_busy" }))).toBe(
      false
    );
  });

  it("is calm when sales wait for another reason and the sync is not retrying", () => {
    vi.spyOn(browserConnection, "isServerFailing").mockReturnValue(false);

    expect(tillFailing(runtimeOf({ pending: 3, reason: "sync_failed" }))).toBe(
      false
    );
    expect(tillFailing(runtimeOf({ pending: 3 }))).toBe(false);
  });
});

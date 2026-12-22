import { logger } from "@polaris/observability/logger";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type AccessLogEntry,
  type AccessLogQueryable,
  createDatabaseAccessLogWriter,
  guardAccessLogWriter,
} from "./access-log";

const entry: AccessLogEntry = {
  event: "login_succeeded",
  ip: "203.0.113.7",
  requestId: "req-1",
  userId: "user-1",
};

describe("guardAccessLogWriter", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("answers false, not true, when the writer throws, and logs why without the IP", async () => {
    const error = vi.spyOn(logger, "error").mockImplementation(() => undefined);
    const guarded = guardAccessLogWriter(() =>
      Promise.reject(new Error("the writer broke for 203.0.113.7"))
    );

    expect(await guarded(entry)).toBe(false);
    expect(error).toHaveBeenCalledWith(
      "auth_access_log_write_failed",
      expect.objectContaining({ reason: "writer_threw", requestId: "req-1" })
    );
    expect(JSON.stringify(error.mock.calls)).not.toContain("203.0.113.7");
  });

  it("passes the answer of a writer that does not throw through unchanged", async () => {
    expect(await guardAccessLogWriter(() => Promise.resolve(true))(entry)).toBe(
      true
    );
    expect(
      await guardAccessLogWriter(() => Promise.resolve(false))(entry)
    ).toBe(false);
  });
});

describe("the database writer: the query it sends", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("casts the address to inet in the call of the function", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [{ result: "recorded" }] });
    await createDatabaseAccessLogWriter({ query } as AccessLogQueryable)(entry);

    const config = query.mock.calls[0]?.[0] as { text: string };
    expect(config.text).toBe(
      "SELECT public.record_auth_access($1::text, $2::text, $3::inet, $4::text) AS result"
    );
  });
});

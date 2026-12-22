import { describe, expect, it, vi } from "vitest";
import {
  LegalAcceptanceRecordError,
  readAcceptedLegalVersions,
  recordLegalAcceptance,
} from "./legal-acceptance";

function connection(rows: Record<string, unknown>[]) {
  return { query: vi.fn(() => Promise.resolve({ rows })) };
}

describe("legal acceptance queries", () => {
  it("waits at most five seconds for the read of the accepted versions", async () => {
    const db = connection([]);

    await readAcceptedLegalVersions(db, "user-1");

    expect(db.query).toHaveBeenCalledWith(
      expect.objectContaining({ query_timeout: 5000 })
    );
  });

  it("waits at most five seconds for the record of an acceptance", async () => {
    const db = connection([{ result: "recorded" }]);

    await recordLegalAcceptance(db, {
      document: "terms",
      origin: "reaceite",
      requestId: "request-1",
      userId: "user-1",
    });

    expect(db.query).toHaveBeenCalledWith(
      expect.objectContaining({ query_timeout: 5000 })
    );
  });

  it("names the refusal of a record so the log tells it from any other error", async () => {
    const db = connection([{ result: "invalid_document" }]);

    const refused = await recordLegalAcceptance(db, {
      document: "terms",
      origin: "signup",
      requestId: "request-1",
      userId: "user-1",
    }).catch((error: unknown) => error);

    expect(refused).toBeInstanceOf(LegalAcceptanceRecordError);
    expect((refused as LegalAcceptanceRecordError).name).toBe(
      "LegalAcceptanceRecordError"
    );
  });
});

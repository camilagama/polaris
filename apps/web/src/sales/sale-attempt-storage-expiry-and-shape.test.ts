import { describe, expect, it } from "vitest";
import { readSaleAttempt, writeSaleAttempt } from "./sale-attempt-storage";
import type { SaleAttempt } from "./sale-form-model";

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    removeItem: (key: string) => {
      data.delete(key);
    },
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
}

const organizationId = "0198e5f0-0000-7000-8000-000000000001";
const MINUTE = 60_000;
const now = new Date("2026-10-13T15:00:00.000Z");
const attemptAt = (ageMs: number): SaleAttempt => {
  const at = new Date(now.getTime() - ageMs).toISOString();
  return {
    commandId: "0198e5f0-0000-7000-8000-0000000000aa",
    occurredAt: at,
    recordedAt: at,
    signature: '{"body":{}}',
  };
};

describe("how long an unconfirmed sale attempt lasts", () => {
  it("is 30 minutes: kept at the limit, forgotten one millisecond after it", () => {
    const storage = memoryStorage();
    writeSaleAttempt(storage, organizationId, attemptAt(30 * MINUTE));
    expect(readSaleAttempt(storage, organizationId, now)).not.toBeNull();

    const late = memoryStorage();
    writeSaleAttempt(late, organizationId, attemptAt(30 * MINUTE + 1));
    expect(readSaleAttempt(late, organizationId, now)).toBeNull();
    expect(late.data.size).toBe(0);
  });
});

describe("a stored attempt that was damaged", () => {
  function stored(change: (value: Record<string, unknown>) => void) {
    const storage = memoryStorage();
    writeSaleAttempt(storage, organizationId, attemptAt(MINUTE));
    const [key] = [...storage.data.keys()];
    if (key === undefined) {
      throw new Error("the attempt was not written");
    }
    const value = JSON.parse(storage.data.get(key) ?? "{}") as Record<
      string,
      unknown
    >;
    change(value);
    storage.data.set(key, JSON.stringify(value));
    return storage;
  }

  it("is read as it was written when nothing changed", () => {
    expect(
      readSaleAttempt(
        stored(() => undefined),
        organizationId,
        now
      )
    ).toMatchObject({ signature: '{"body":{}}' });
  });

  it("is not trusted when the recording instant is a number", () => {
    const storage = stored((value) => {
      value.recordedAt = now.getTime() - MINUTE;
    });
    expect(readSaleAttempt(storage, organizationId, now)).toBeNull();
  });

  it("is not trusted when the signature is a list that has an element", () => {
    const storage = stored((value) => {
      value.signature = ["sig"];
    });
    expect(readSaleAttempt(storage, organizationId, now)).toBeNull();
  });
});

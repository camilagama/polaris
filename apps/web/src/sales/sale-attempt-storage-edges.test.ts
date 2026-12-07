import { describe, expect, it } from "vitest";
import {
  clearSaleAttempts,
  readSaleAttempt,
  readSaleAttemptState,
  SALE_ATTEMPT_MAX_AGE_MS,
  writeSaleAttempt,
} from "./sale-attempt-storage";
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

const organizationId = "0198e5f0-0000-7000-8000-000000000002";
const ATTEMPT_KEY = `polaris.sale.attempt.v1:${organizationId}`;
const now = new Date("2026-10-13T15:00:00.000Z");
const attemptAt = (recordedAt: Date): SaleAttempt => ({
  commandId: "0198e5f0-0000-7000-8000-0000000000bb",
  occurredAt: recordedAt.toISOString(),
  recordedAt: recordedAt.toISOString(),
  signature: '{"body":{}}',
});
const ago = (ms: number) => new Date(now.getTime() - ms);

describe("how long an unconfirmed sale attempt is kept", () => {
  it("keeps an attempt written this very instant and one exactly at the limit, and drops one a millisecond past it", () => {
    for (const recordedAt of [now, ago(SALE_ATTEMPT_MAX_AGE_MS)]) {
      const storage = memoryStorage();
      writeSaleAttempt(storage, organizationId, attemptAt(recordedAt));
      expect(readSaleAttempt(storage, organizationId, now)).toEqual(
        attemptAt(recordedAt)
      );
    }
    const past = memoryStorage();
    writeSaleAttempt(
      past,
      organizationId,
      attemptAt(ago(SALE_ATTEMPT_MAX_AGE_MS + 1))
    );
    expect(readSaleAttempt(past, organizationId, now)).toBeNull();
    expect(past.data.has(ATTEMPT_KEY)).toBe(false);
  });

  it("drops an attempt from one millisecond in the future of this clock", () => {
    const storage = memoryStorage();
    writeSaleAttempt(storage, organizationId, attemptAt(ago(-1)));
    expect(readSaleAttempt(storage, organizationId, now)).toBeNull();
  });

  it("drops an attempt whose instant is not a date, and forgets it", () => {
    const storage = memoryStorage();
    storage.setItem(
      ATTEMPT_KEY,
      JSON.stringify({ ...attemptAt(now), recordedAt: "not a date" })
    );
    expect(readSaleAttempt(storage, organizationId, now)).toBeNull();
    expect(storage.data.has(ATTEMPT_KEY)).toBe(false);
  });
});

describe("the attempt of a cart that came back, at the edge of its draft", () => {
  const draftStartedAt = ago(SALE_ATTEMPT_MAX_AGE_MS + 60_000);

  it("belongs to the cart when it was made the very instant the draft started, and not when it was made a millisecond before", () => {
    const storage = memoryStorage();
    const old = attemptAt(draftStartedAt);
    writeSaleAttempt(storage, organizationId, old, true);
    expect(
      readSaleAttemptState(
        storage,
        organizationId,
        now,
        draftStartedAt.toISOString()
      )
    ).toEqual({ attempt: old, outcomeUnknown: true, unsettled: true });
    const before = memoryStorage();
    writeSaleAttempt(
      before,
      organizationId,
      attemptAt(new Date(draftStartedAt.getTime() - 1)),
      true
    );
    expect(
      readSaleAttemptState(
        before,
        organizationId,
        now,
        draftStartedAt.toISOString()
      )
    ).toBeNull();
  });
});

describe("an attempt written with no flags", () => {
  it("is settled: not unsettled and its outcome is not unknown", () => {
    const storage = memoryStorage();
    writeSaleAttempt(storage, organizationId, attemptAt(ago(60_000)));
    expect(
      readSaleAttemptState(
        storage,
        organizationId,
        now,
        ago(120_000).toISOString()
      )
    ).toEqual({
      attempt: attemptAt(ago(60_000)),
      outcomeUnknown: false,
      unsettled: false,
    });
  });
});

describe("which stored attempts are readable", () => {
  it.each([
    ["an empty command id", { commandId: "" }],
    ["a command id that is not text", { commandId: 7 }],
    ["an instant of the sale that is not text", { occurredAt: 7 }],
    ["no instant of the sale", { occurredAt: undefined }],
    ["an empty signature", { signature: "" }],
    ["a signature that is not text", { signature: 7 }],
  ])("reads nothing from an attempt with %s", (_name, broken) => {
    const storage = memoryStorage();
    storage.setItem(
      ATTEMPT_KEY,
      JSON.stringify({ ...attemptAt(ago(60_000)), ...broken })
    );
    expect(readSaleAttempt(storage, organizationId, now)).toBeNull();
  });

  it("keeps the profile of a sale paid with a single part", () => {
    const storage = memoryStorage();
    const profile = { expectedVersion: 3, id: "profile-1" };
    storage.setItem(
      ATTEMPT_KEY,
      JSON.stringify({ ...attemptAt(ago(60_000)), paymentProfiles: [profile] })
    );
    expect(
      readSaleAttempt(storage, organizationId, now)?.paymentProfiles
    ).toEqual([profile]);
  });
});

describe("clearing the attempts of the tab, one of them unreadable", () => {
  it("does not keep, as sent with no answer, an attempt it cannot read", () => {
    const data = new Map<string, string>([
      [`polaris.sale.attempt.v1:${organizationId}`, "{broken"],
    ]);
    const storage = {
      getItem: (name: string) => data.get(name) ?? null,
      key: (index: number) => [...data.keys()][index] ?? null,
      get length() {
        return data.size;
      },
      removeItem: (name: string) => {
        data.delete(name);
      },
      setItem: (name: string, value: string) => {
        data.set(name, value);
      },
    };
    clearSaleAttempts(storage, null, true);
    expect(data.size).toBe(0);
  });
});

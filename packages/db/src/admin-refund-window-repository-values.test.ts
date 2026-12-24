import { describe, expect, it, vi } from "vitest";
import { readRefundWindow } from "./admin-refund-window-repository";
import type { AdminQueryable } from "./platform-principal-repository";

const PRINCIPAL = "0199a0a0-0000-7000-8000-000000000001";
const CASE = "0199a0a0-0000-7000-8000-0000000000c1";

const answer = {
  accessEndsAt: "2026-11-10T12:00:00+00:00",
  cancelAtPeriodEnd: false,
  currentChargeAmount: "29.90",
  firstChargeAmount: "24.90",
  firstChargeAt: "2026-10-10T18:30:00+00:00",
  method: "card",
  now: "2026-10-12T12:00:00+00:00",
  refundRequestedAt: null,
  revokedReason: null,
  revokedThrough: null,
  state: "active",
};

function read(query: () => Promise<unknown>) {
  return readRefundWindow(
    { query: vi.fn(query) } as unknown as AdminQueryable,
    PRINCIPAL,
    CASE,
    "org-1"
  );
}

const readAnswer = (result: unknown) =>
  read(() => Promise.resolve({ rows: [{ result }] }));

describe("the values of the window the function can answer", () => {
  it.each(["card", "pix_automatic"])("reads the method %s", async (method) => {
    expect(await readAnswer({ ...answer, method })).toMatchObject({ method });
  });

  it.each(["chargeback", "refund", "won"])(
    "reads the revocation %s",
    async (revokedReason) => {
      expect(await readAnswer({ ...answer, revokedReason })).toMatchObject({
        revokedReason,
      });
    }
  );

  it.each(["now", "accessEndsAt", "firstChargeAt"])(
    "fails closed on a number where %s is an instant",
    async (key) => {
      await expect(readAnswer({ ...answer, [key]: 0 })).rejects.toThrow(
        "refund_window_unreadable"
      );
    }
  );
});

describe("a failure of the read that is not the function's refusal", () => {
  it("is passed on as it is, so the log keeps its code", async () => {
    const failure = Object.assign(new Error("canceling statement"), {
      code: "57014",
    });

    await expect(read(() => Promise.reject(failure))).rejects.toBe(failure);
  });
});

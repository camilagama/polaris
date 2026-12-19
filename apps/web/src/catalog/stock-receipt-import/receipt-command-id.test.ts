import { isUuid } from "@polaris/domain/ids/uuid";
import { describe, expect, it } from "vitest";
import {
  type ReceiptCommandIdInput,
  receiptCommandId,
  receiptFileHash,
} from "./receipt-command-id";

const UUID_V8 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const FILE_HASH = "a".repeat(64);

const base: ReceiptCommandIdInput = {
  fileHash: FILE_HASH,
  organizationId: "org-1",
  quantity: 12,
  rowNumber: 2,
  storeToday: "2026-12-19",
  unitCost: "10.50",
  variantId: "0199c2d0-0000-7000-9000-000000000001",
};

describe("receiptCommandId", () => {
  it("gives the same id to the same entry", async () => {
    expect(await receiptCommandId({ ...base })).toBe(
      await receiptCommandId({ ...base })
    );
  });

  it("keeps the id of a known entry, so a deploy does not turn a resend into a new entry", async () => {
    expect(await receiptCommandId(base)).toBe(
      "99a6f701-2fd9-8c3d-a3a4-a76440d2a6d2"
    );
  });

  it("is a UUID of version 8 and of the RFC variant", async () => {
    const id = await receiptCommandId(base);
    expect(isUuid(id)).toBe(true);
    expect(id.charAt(14)).toBe("8");
    expect("89ab").toContain(id.charAt(19));
  });

  it("keeps the shape for inputs that give other digests", async () => {
    const ids = await Promise.all(
      Array.from({ length: 64 }, (_, index) =>
        receiptCommandId({ ...base, rowNumber: index + 1 })
      )
    );
    for (const id of ids) {
      expect(id).toMatch(UUID_V8);
    }
    expect(new Set(ids).size).toBe(64);
  });

  it("another day, another id", async () => {
    expect(
      await receiptCommandId({ ...base, storeToday: "2026-12-20" })
    ).not.toBe(await receiptCommandId(base));
  });

  it.each([
    ["organization", { organizationId: "org-2" }],
    ["file", { fileHash: "b".repeat(64) }],
    ["row", { rowNumber: 3 }],
    ["variant", { variantId: "0199c2d0-0000-7000-9000-000000000002" }],
    ["quantity", { quantity: 13 }],
    ["cost", { unitCost: "10.51" }],
  ] as const)("another %s, another id", async (_name, change) => {
    expect(await receiptCommandId({ ...base, ...change })).not.toBe(
      await receiptCommandId(base)
    );
  });

  it("does not move a field into the next one", async () => {
    expect(
      await receiptCommandId({ ...base, quantity: 1, unitCost: "20" })
    ).not.toBe(
      await receiptCommandId({ ...base, quantity: 12, unitCost: "0" })
    );
  });
});

describe("receiptFileHash", () => {
  it("is the SHA-256 of the bytes", async () => {
    expect(await receiptFileHash(new TextEncoder().encode("abc"))).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
    );
  });

  it("changes with one byte of the file", async () => {
    const one = new TextEncoder().encode("Nome;Quantidade\nA;1\n");
    const other = new TextEncoder().encode("Nome;Quantidade\nA;2\n");
    expect(await receiptFileHash(one)).not.toBe(await receiptFileHash(other));
  });
});

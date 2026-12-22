import { describe, expect, it } from "vitest";
import {
  type ReceiptCommandIdInput,
  receiptCommandId,
} from "./receipt-command-id";

const base: ReceiptCommandIdInput = {
  fileHash: "a".repeat(64),
  organizationId: "org-1",
  quantity: 12,
  rowNumber: 1,
  storeToday: "2026-12-19",
  unitCost: "10.50",
  variantId: "0199c2d0-0000-7000-9000-000000000001",
};

const VARIANT_DIGIT_BY_ROW = [
  { digit: "a", rowNumber: 1 },
  { digit: "b", rowNumber: 3 },
  { digit: "8", rowNumber: 7 },
  { digit: "9", rowNumber: 10 },
];

describe("receiptCommandId: o dígito da variante RFC usa os quatro valores", () => {
  it.each(VARIANT_DIGIT_BY_ROW)(
    "a linha $rowNumber tem o dígito $digit",
    async ({ digit, rowNumber }) => {
      const id = await receiptCommandId({ ...base, rowNumber });
      expect(id.charAt(19)).toBe(digit);
    }
  );
});

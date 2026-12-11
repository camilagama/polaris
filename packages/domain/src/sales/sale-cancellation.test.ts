import { describe, expect, it } from "vitest";
import {
  CANCEL_SALE_COMMAND_VERSION,
  CANCELLATION_REASON_CODES,
  InvalidSaleCancellationError,
  isCancellationReasonCode,
  MAX_CANCELLATION_NOTE_CODE_POINTS,
  normalizeCancellationNote,
  normalizeCancelSaleCommand,
  planCancellationRestock,
  UnsupportedSaleCancellationCommandVersionError,
} from "./sale-cancellation";

const commandId = "0190a9d2-7c4c-7b2f-9c0e-5f4f4f0d6a11";
const saleId = "0190a9d2-7c4c-7b2f-9c0e-5f4f4f0d6a12";

function input(overrides: Record<string, unknown> = {}) {
  return {
    commandId,
    commandVersion: CANCEL_SALE_COMMAND_VERSION,
    saleId,
    ...overrides,
  } as Parameters<typeof normalizeCancelSaleCommand>[0];
}

describe("normalizeCancelSaleCommand", () => {
  it("accepts a bare cancellation with no reason", () => {
    expect(normalizeCancelSaleCommand(input())).toEqual({
      commandId,
      reasonCode: null,
      reasonNote: null,
      saleId,
    });
  });

  it("lowercases ids and trims the note", () => {
    expect(
      normalizeCancelSaleCommand(
        input({
          commandId: commandId.toUpperCase(),
          reasonCode: "customer_request",
          reasonNote: "  cliente desistiu \n",
          saleId: saleId.toUpperCase(),
        })
      )
    ).toEqual({
      commandId,
      reasonCode: "customer_request",
      reasonNote: "cliente desistiu",
      saleId,
    });
  });

  it("accepts every structured reason and requires a note only for other", () => {
    for (const reasonCode of CANCELLATION_REASON_CODES) {
      if (reasonCode === "other") {
        expect(() => normalizeCancelSaleCommand(input({ reasonCode }))).toThrow(
          InvalidSaleCancellationError
        );
        expect(
          normalizeCancelSaleCommand(
            input({ reasonCode, reasonNote: "outro motivo" })
          ).reasonNote
        ).toBe("outro motivo");
      } else {
        expect(
          normalizeCancelSaleCommand(input({ reasonCode })).reasonCode
        ).toBe(reasonCode);
      }
    }
  });

  it("rejects an unknown reason and a note without a reason", () => {
    expect(() =>
      normalizeCancelSaleCommand(input({ reasonCode: "fraud" }))
    ).toThrow(InvalidSaleCancellationError);
    expect(() =>
      normalizeCancelSaleCommand(input({ reasonNote: "só a nota" }))
    ).toThrow(InvalidSaleCancellationError);
    expect(() =>
      normalizeCancelSaleCommand(
        input({ reasonCode: "other", reasonNote: "   " })
      )
    ).toThrow(InvalidSaleCancellationError);
  });

  it("limits the note to 500 Unicode code points", () => {
    const limit = "𝒳".repeat(MAX_CANCELLATION_NOTE_CODE_POINTS);
    expect(
      normalizeCancelSaleCommand(
        input({ reasonCode: "other", reasonNote: limit })
      ).reasonNote
    ).toBe(limit);
    expect(() =>
      normalizeCancelSaleCommand(
        input({ reasonCode: "other", reasonNote: `${limit}x` })
      )
    ).toThrow(InvalidSaleCancellationError);
  });

  it("rejects notes PostgreSQL could not store faithfully", () => {
    for (const reasonNote of [
      "com\u0000nulo",
      "surrogate \ud800 solto",
      "x".repeat(5000),
    ]) {
      expect(() =>
        normalizeCancelSaleCommand(input({ reasonCode: "other", reasonNote }))
      ).toThrow(InvalidSaleCancellationError);
    }
  });

  it("rejects unsupported versions and malformed ids", () => {
    expect(() =>
      normalizeCancelSaleCommand(input({ commandVersion: 2 }))
    ).toThrow(UnsupportedSaleCancellationCommandVersionError);
    expect(() =>
      normalizeCancelSaleCommand(input({ commandId: "nope" }))
    ).toThrow(InvalidSaleCancellationError);
    expect(() => normalizeCancelSaleCommand(input({ saleId: "nope" }))).toThrow(
      InvalidSaleCancellationError
    );
  });
});

describe("isCancellationReasonCode", () => {
  it.each(["customer_request", "entry_error", "payment_issue", "other"])(
    "accepts %s",
    (code) => {
      expect(isCancellationReasonCode(code)).toBe(true);
    }
  );

  it.each([
    ["a return reason code", "defective"],
    ["a different case", "Other"],
    ["an empty string", ""],
    ["undefined", undefined],
    ["a number", 1],
  ])("rejects %s", (_label, value) => {
    expect(isCancellationReasonCode(value)).toBe(false);
  });
});

describe("normalizeCancellationNote", () => {
  it("returns null for null, undefined and blank text", () => {
    expect(normalizeCancellationNote(null)).toBeNull();
    expect(normalizeCancellationNote(undefined)).toBeNull();
    expect(normalizeCancellationNote("   ")).toBeNull();
  });

  it("trims the note", () => {
    expect(normalizeCancellationNote("  nota  ")).toBe("nota");
  });

  it("accepts 500 code points even though they take 1000 UTF-16 units", () => {
    const note = "😀".repeat(MAX_CANCELLATION_NOTE_CODE_POINTS);
    expect(note.length).toBe(MAX_CANCELLATION_NOTE_CODE_POINTS * 2);
    expect(normalizeCancellationNote(note)).toBe(note);
  });

  it("trims before counting: 500 code points between spaces are accepted", () => {
    const note = "a".repeat(MAX_CANCELLATION_NOTE_CODE_POINTS);
    expect(normalizeCancellationNote(`   ${note}   `)).toBe(note);
    expect(normalizeCancellationNote(`\n\t${note} \u00A0`)).toBe(note);
  });

  it("trims before the length bound: 500 emoji between spaces are accepted without the spaces", () => {
    const note = "😀".repeat(MAX_CANCELLATION_NOTE_CODE_POINTS);
    expect(normalizeCancellationNote(`  ${note}  `)).toBe(note);
  });

  it("still rejects 501 emoji between spaces", () => {
    expect(() =>
      normalizeCancellationNote(
        `  ${"😀".repeat(MAX_CANCELLATION_NOTE_CODE_POINTS + 1)}  `
      )
    ).toThrow(InvalidSaleCancellationError);
  });

  it("still rejects a very long note", () => {
    expect(() => normalizeCancellationNote("x".repeat(5000))).toThrow(
      InvalidSaleCancellationError
    );
  });

  it("counts code points, not UTF-16 units: 499 emoji and 2 letters are 501 in 1000 units", () => {
    const note = `${"😀".repeat(MAX_CANCELLATION_NOTE_CODE_POINTS - 1)}ab`;
    expect(note.length).toBe(MAX_CANCELLATION_NOTE_CODE_POINTS * 2);
    expect(() => normalizeCancellationNote(note)).toThrow(
      InvalidSaleCancellationError
    );
  });

  it("rejects 501 emoji code points", () => {
    expect(() =>
      normalizeCancellationNote(
        "😀".repeat(MAX_CANCELLATION_NOTE_CODE_POINTS + 1)
      )
    ).toThrow(InvalidSaleCancellationError);
  });

  it("rejects 501 code points", () => {
    expect(() =>
      normalizeCancellationNote(
        "a".repeat(MAX_CANCELLATION_NOTE_CODE_POINTS + 1)
      )
    ).toThrow(InvalidSaleCancellationError);
  });

  it("rejects a note of 1001 characters", () => {
    expect(() =>
      normalizeCancellationNote(
        "a".repeat(MAX_CANCELLATION_NOTE_CODE_POINTS * 2 + 1)
      )
    ).toThrow(InvalidSaleCancellationError);
  });

  it.each([
    ["a null character", "a\u0000b"],
    ["a lone surrogate", "\uD800"],
    ["a value that is not a string", 42 as unknown as string],
  ])("rejects %s", (_label, value) => {
    expect(() => normalizeCancellationNote(value)).toThrow(
      InvalidSaleCancellationError
    );
  });
});

describe("planCancellationRestock", () => {
  it("restores every item at its own snapshot cost, in position order", () => {
    expect(
      planCancellationRestock([
        {
          position: 1,
          productId: "p2",
          quantity: 3,
          unitCost: null,
          variantId: "v2",
        },
        {
          position: 0,
          productId: "p1",
          quantity: 2,
          unitCost: "12.345678",
          variantId: "v1",
        },
      ])
    ).toEqual([
      {
        position: 0,
        productId: "p1",
        quantity: 2,
        unitCost: "12.345678",
        variantId: "v1",
      },
      {
        position: 1,
        productId: "p2",
        quantity: 3,
        unitCost: null,
        variantId: "v2",
      },
    ]);
  });

  it("refuses a sale without items", () => {
    expect(() => planCancellationRestock([])).toThrow(
      InvalidSaleCancellationError
    );
  });
});

import type { InventoryBalanceEntryReadModel } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import { isSaleFormState } from "../sales/sale-draft-storage";
import { NO_PROFILE_CHOICE } from "../sales/sale-form-model";
import type { OutboxCommand } from "./outbox/command";
import {
  buildRedoDraft,
  type RedoLineProblem,
  redoProblemText,
} from "./sale-redo";

const uuid = (n: number) =>
  `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;
const MUG = uuid(10);
const SHIRT = uuid(11);

let ids = 0;
const createId = () => {
  ids += 1;
  return uuid(1000 + ids);
};

const entry = (
  overrides: Partial<InventoryBalanceEntryReadModel> & { variantId: string }
): InventoryBalanceEntryReadModel => ({
  isDefaultVariant: true,
  listPrice: "35.00",
  movingAverageCost: null,
  productId: uuid(20),
  productName: "Caneca",
  productStatus: "active",
  quantity: 10,
  sku: null,
  updatedAt: null,
  values: [],
  version: 1,
  ...overrides,
});

const sale = (payload: Record<string, unknown> = {}): OutboxCommand => ({
  attempts: 1,
  baseVersion: null,
  commandId: uuid(500),
  createdAt: "2026-11-02T10:00:00.000Z",
  deviceId: uuid(1),
  lastAttemptAt: null,
  lease: "lease",
  organizationId: uuid(2),
  payload: {
    adjustments: [],
    items: [
      {
        chargedUnitPrice: "35.00",
        listedUnitPrice: "40.00",
        quantity: 2,
        variantId: MUG,
      },
    ],
    occurredAt: "2026-11-02T10:00:00.000Z",
    payment: {
      anticipationRequested: false,
      installmentPlan: null,
      installments: null,
      method: "cash",
    },
    recordedAt: "2026-11-02T10:00:00.000Z",
    ...payload,
  },
  rejection: { at: "2026-11-02T11:00:00.000Z", code: "authorization_revoked" },
  seq: 1,
  status: "rejected",
  type: "sale.confirm",
});

describe("the form of a refused sale", () => {
  it("brings back the lines, quantities, prices, adjustments and payment, with fresh line ids", () => {
    const result = buildRedoDraft(
      sale({
        adjustments: [
          { kind: "discount", value: { percentage: "10", type: "percentage" } },
          { kind: "freight", value: { amount: "5.5", type: "fixed" } },
        ],
        items: [
          {
            chargedUnitPrice: "35.00",
            listedUnitPrice: "40.00",
            quantity: 2,
            variantId: MUG,
          },
          {
            chargedUnitPrice: "20.00",
            listedUnitPrice: "20.00",
            quantity: 1,
            variantId: SHIRT,
          },
        ],
        payment: {
          anticipationRequested: true,
          installmentPlan: "merchant",
          installments: 3,
          method: "credit_card",
        },
      }),
      [
        entry({ variantId: MUG }),
        entry({ productName: "Camisa", variantId: SHIRT }),
      ],
      createId
    );

    expect(result.kind).toBe("ready");
    if (result.kind !== "ready") {
      return;
    }
    expect(result.form.items.map((item) => item.productId)).toEqual([
      uuid(20),
      uuid(20),
    ]);
    expect(
      result.form.items.map(
        ({
          chargedUnitPrice,
          label,
          listedUnitPrice,
          quantity,
          variantId,
        }) => ({
          chargedUnitPrice,
          label,
          listedUnitPrice,
          quantity,
          variantId,
        })
      )
    ).toEqual([
      {
        chargedUnitPrice: "35,00",
        label: expect.stringContaining("Caneca"),
        listedUnitPrice: "40,00",
        quantity: "2",
        variantId: MUG,
      },
      {
        chargedUnitPrice: "20,00",
        label: expect.stringContaining("Camisa"),
        listedUnitPrice: "20,00",
        quantity: "1",
        variantId: SHIRT,
      },
    ]);
    expect(
      result.form.adjustments.map(({ kind, value, valueType }) => ({
        kind,
        value,
        valueType,
      }))
    ).toEqual([
      { kind: "discount", value: "10", valueType: "percentage" },
      { kind: "freight", value: "5,50", valueType: "fixed" },
    ]);
    expect(result.form.payment).toEqual({
      anticipationRequested: true,
      installmentPlan: "merchant",
      installments: "3",
      method: "credit_card",
    });
    expect(result.form.profile.choice).toBe("none");
    expect(isSaleFormState(result.form)).toBe(true);
  });

  it("carries the payment profile it was priced with, by id and version", () => {
    const result = buildRedoDraft(
      sale({ paymentProfile: { expectedVersion: 4, id: uuid(77) } }),
      [entry({ variantId: MUG })],
      createId
    );
    expect(result.kind === "ready" && result.form.profile).toEqual({
      choice: uuid(77),
      reviewNotice: null,
      seenVersion: 4,
    });
  });

  it("does not fill the form when a variant left the catalog, and says which line", () => {
    const result = buildRedoDraft(sale(), [], createId);
    expect(result).toEqual({
      kind: "blocked",
      problems: [
        { kind: "unavailable", label: "Item 1 (2 unidades a R$ 35,00)" },
      ],
    });
  });

  it("writes the quantity of the missing line with the thousands dot", () => {
    const result = buildRedoDraft(
      sale({
        items: [
          {
            chargedUnitPrice: "35.00",
            listedUnitPrice: "40.00",
            quantity: 1234,
            variantId: MUG,
          },
        ],
      }),
      [],
      createId
    );
    expect(result).toEqual({
      kind: "blocked",
      problems: [
        { kind: "unavailable", label: "Item 1 (1.234 unidades a R$ 35,00)" },
      ],
    });
  });

  it("does not fill the form when the product was archived", () => {
    const result = buildRedoDraft(
      sale(),
      [entry({ productStatus: "archived", variantId: MUG })],
      createId
    );
    expect(result).toEqual({
      kind: "blocked",
      problems: [{ kind: "archived", label: "Caneca" }],
    });
  });

  it("does not fill the form when the stock no longer covers the sale, summing lines of one variant", () => {
    const line = {
      chargedUnitPrice: "35.00",
      listedUnitPrice: "35.00",
      quantity: 2,
      variantId: MUG,
    };
    const result = buildRedoDraft(
      sale({ items: [line, line] }),
      [entry({ quantity: 3, variantId: MUG })],
      createId
    );
    expect(result).toEqual({
      kind: "blocked",
      problems: [
        { available: 3, kind: "short", label: "Caneca", requested: 4 },
      ],
    });
  });

  it("says an archived product once, however many lines sell it", () => {
    const line = {
      chargedUnitPrice: "35.00",
      listedUnitPrice: "35.00",
      quantity: 1,
      variantId: MUG,
    };
    const result = buildRedoDraft(
      sale({ items: [line, line] }),
      [entry({ productStatus: "archived", variantId: MUG })],
      createId
    );
    expect(result.kind === "blocked" && result.problems).toHaveLength(1);
  });

  it("names the variant, not only the product, so two sizes are not mistaken", () => {
    const result = buildRedoDraft(
      sale(),
      [
        entry({
          quantity: 0,
          values: [{ optionName: "size", optionValueName: "G" }],
          variantId: MUG,
        }),
      ],
      createId
    );
    expect(result.kind === "blocked" && result.problems[0]?.label).toContain(
      "G"
    );
  });

  it("lists every problem, not only the first, and fills nothing from the lines that are fine", () => {
    const result = buildRedoDraft(
      sale({
        items: [
          {
            chargedUnitPrice: "35.00",
            listedUnitPrice: "35.00",
            quantity: 1,
            variantId: MUG,
          },
          {
            chargedUnitPrice: "20.00",
            listedUnitPrice: "20.00",
            quantity: 1,
            variantId: SHIRT,
          },
        ],
      }),
      [entry({ variantId: MUG })],
      createId
    );
    expect(result.kind).toBe("blocked");
    expect(result.kind === "blocked" && result.problems).toHaveLength(1);
  });

  it("reads a payload it cannot understand as unreadable, never as an empty sale", () => {
    expect(buildRedoDraft(sale({ items: [] }), [], createId)).toEqual({
      kind: "unreadable",
    });
    expect(buildRedoDraft({ ...sale(), payload: "x" }, [], createId)).toEqual({
      kind: "unreadable",
    });
  });
});

const part = (
  amount: string,
  method: string,
  overrides: Record<string, unknown> = {}
) => ({
  amount,
  anticipationRequested: false,
  installmentPlan: null,
  installments: null,
  method,
  paymentProfile: null,
  ...overrides,
});

function splitSale(parts: readonly unknown[]): OutboxCommand {
  const { payment: _payment, ...single } = sale().payload as {
    payment: unknown;
  };
  return {
    ...sale(),
    payload: {
      ...single,
      payments: parts,
    } as unknown as OutboxCommand["payload"],
    rejection: {
      at: "2026-11-02T11:00:00.000Z",
      code: "payment_profile_changed",
    },
  };
}

describe("the form of a refused sale paid in parts", () => {
  const cardProfile = { expectedVersion: 2, id: uuid(40) };
  const pixProfile = { expectedVersion: 7, id: uuid(41) };

  it("comes back split: part 1 in the payment of the form, part 2 typed, each with its method, amount, credit fields and profile at the version seen", () => {
    const built = buildRedoDraft(
      splitSale([
        part("30.00", "pix", { paymentProfile: pixProfile }),
        part("40.00", "credit_card", {
          anticipationRequested: true,
          installmentPlan: "merchant",
          installments: 3,
          paymentProfile: cardProfile,
        }),
      ]),
      [entry({ variantId: MUG })],
      createId
    );
    if (built.kind !== "ready") {
      throw new Error(`expected a form, got ${built.kind}`);
    }
    expect(built.form.payment).toEqual({
      anticipationRequested: false,
      installmentPlan: "",
      installments: "",
      method: "pix",
    });
    expect(built.form.profile).toEqual({
      choice: pixProfile.id,
      reviewNotice: null,
      seenVersion: 7,
    });
    expect(built.form.split).toEqual({
      firstAmount: "30,00",
      second: {
        amount: "40,00",
        payment: {
          anticipationRequested: true,
          installmentPlan: "merchant",
          installments: "3",
          method: "credit_card",
        },
        profile: { choice: cardProfile.id, reviewNotice: null, seenVersion: 2 },
      },
      totalSeen: "70.00",
    });
    expect(isSaleFormState(built.form)).toBe(true);
  });

  it("keeps a part with no profile as 'Sem perfil', never as a profile left to choose", () => {
    const built = buildRedoDraft(
      splitSale([
        part("30.00", "cash"),
        part("40.00", "pix", { paymentProfile: pixProfile }),
      ]),
      [entry({ variantId: MUG })],
      createId
    );
    if (built.kind !== "ready") {
      throw new Error(`expected a form, got ${built.kind}`);
    }
    expect(built.form.profile.choice).toBe(NO_PROFILE_CHOICE);
    expect(built.form.split?.second.profile.choice).toBe(pixProfile.id);
  });

  it("is unreadable with a third part, which the screen does not hold: never brought back with a part dropped", () => {
    expect(
      buildRedoDraft(
        splitSale([
          part("20.00", "pix"),
          part("20.00", "cash"),
          part("30.00", "pix"),
        ]),
        [entry({ variantId: MUG })],
        createId
      )
    ).toEqual({ kind: "unreadable" });
  });

  it("is blocked like any sale when a line cannot be sold as it was", () => {
    expect(
      buildRedoDraft(
        splitSale([part("30.00", "pix"), part("40.00", "cash")]),
        [entry({ quantity: 1, variantId: MUG })],
        createId
      ).kind
    ).toBe("blocked");
  });
});

describe("what stopped the redo, in words", () => {
  it("names the line and the reason for each kind", () => {
    const problems: RedoLineProblem[] = [
      { kind: "archived", label: "Caneca" },
      { available: 1, kind: "short", label: "Camisa", requested: 3 },
      { kind: "unavailable", label: "Item 2 (1 unidade a R$ 9,00)" },
    ];
    expect(problems.map(redoProblemText)).toEqual([
      "Caneca: o produto foi arquivado e não está mais à venda.",
      "Camisa: a venda tinha 3 unidades e o saldo é 1.",
      "Item 2 (1 unidade a R$ 9,00): não está mais no catálogo.",
    ]);
  });

  it("writes the quantities with the thousands dot and the unit in full", () => {
    expect(
      redoProblemText({
        available: 1234,
        kind: "short",
        label: "Camisa",
        requested: 1500,
      })
    ).toBe("Camisa: a venda tinha 1.500 unidades e o saldo é 1.234.");
    expect(
      redoProblemText({
        available: 0,
        kind: "short",
        label: "Camisa",
        requested: 1,
      })
    ).toBe("Camisa: a venda tinha 1 unidade e o saldo é 0.");
  });
});

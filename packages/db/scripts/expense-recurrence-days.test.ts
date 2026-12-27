import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const gateSource = readFileSync(
  new URL("./verify-expense-recurrence-gate.ts", import.meta.url),
  "utf8"
);

const SALE_DAY = /occurredAt: storeNoon\((dateFrom\(today, -\d+\))\)/;
const GOAL_START =
  /\[\s*goalStore\.organizationId,\s*(today|dateFrom\(today, -?\d+\)),/;

function unpinnedSales(source: string): number {
  const calls = source.split("confirmPlainSale(").slice(1);
  return calls.filter(
    (call) => !call.split(");")[0]?.includes("occurredAt: storeNoon(")
  ).length;
}

describe("the seeded sales of the expense recurrence gate", () => {
  it("every confirmPlainSale of the gate carries the noon of a store day", () => {
    expect(gateSource.split("confirmPlainSale(").length - 1).toBeGreaterThan(0);
    expect(unpinnedSales(gateSource)).toBe(0);
  });

  it.each([
    ["without an instant", ""],
    ["with an instant hours back", ", { occurredAt: recentInstant() }"],
  ])("rejects a sale seeded %s", (_name, options) => {
    const planted = `${gateSource}\nawait confirmPlainSale(rt, tenant, [{ quantity: 1, variantId: "x" }]${options});\n`;
    expect(unpinnedSales(planted)).toBe(unpinnedSales(gateSource) + 1);
  });

  it("starts the goal on the day of its sale", () => {
    const saleDay = SALE_DAY.exec(gateSource)?.[1];
    expect(saleDay).toBeDefined();
    expect(GOAL_START.exec(gateSource)?.[1]).toBe(saleDay);
  });
});

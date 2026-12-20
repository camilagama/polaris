import { describe, expect, it } from "vitest";
import { polarisContract } from "./index";

interface StandardSchemaV1 {
  "~standard": {
    validate: (
      value: unknown
    ) =>
      | { issues?: readonly unknown[] }
      | Promise<{ issues?: readonly unknown[] }>;
  };
}

function inputOf(procedure: unknown): StandardSchemaV1 {
  const schema = (procedure as { "~orpc": { inputSchema?: StandardSchemaV1 } })[
    "~orpc"
  ].inputSchema;
  if (!schema) {
    throw new Error("no input schema");
  }
  return schema;
}

async function accepts(procedure: unknown, input: unknown): Promise<boolean> {
  const result = await inputOf(procedure)["~standard"].validate(input);
  return !result.issues;
}

const organizationId = "org-1";
const { save } = polarisContract.stockSettings;

describe("the low-stock limit in the contract", () => {
  it.each([
    ["empty (off)", null],
    ["the lowest", 1],
    ["a middle value", 250],
    ["the highest", 9999],
  ])("saves %s", async (_label, lowStockThreshold) => {
    expect(await accepts(save, { lowStockThreshold, organizationId })).toBe(
      true
    );
  });

  it.each([
    ["zero", 0],
    ["above the highest", 10_000],
    ["negative", -1],
    ["fractional", 1.5],
    ["text", "abc"],
    ["numeric text", "5"],
    ["missing", undefined],
    ["not a number", Number.NaN],
    ["infinite", Number.POSITIVE_INFINITY],
  ])("refuses %s", async (_label, lowStockThreshold) => {
    expect(await accepts(save, { lowStockThreshold, organizationId })).toBe(
      false
    );
  });

  it("asks for the store on both procedures, as a context and not as proof", async () => {
    expect(await accepts(save, { lowStockThreshold: 3 })).toBe(false);
    expect(await accepts(polarisContract.stockSettings.get, {})).toBe(false);
    expect(
      await accepts(polarisContract.stockSettings.get, { organizationId })
    ).toBe(true);
  });

  it("marks reading as a read and saving as a write for the rate limit", () => {
    const kindOf = (procedure: unknown) =>
      (procedure as { "~orpc": { meta: { kind?: string } } })["~orpc"].meta
        .kind;
    expect(kindOf(polarisContract.stockSettings.get)).toBe("read");
    expect(kindOf(save)).toBe("write");
  });
});

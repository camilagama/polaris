import { describe, expect, it } from "vitest";
import type { FetchLike } from "../http";
import { createAsaasPort } from "./port";

const CHECKOUT_ID = "7a1d5c20-3b4e-4f60-9a8b-0c1d2e3f4a5b";
const CHECKOUT_LINK = `https://sandbox.asaas.com/checkoutSession/show?id=${CHECKOUT_ID}`;

async function checkoutBodyFor(cycleMonths: 1 | 6 | 12) {
  const bodies: string[] = [];
  const fetch: FetchLike = (_url, init) => {
    bodies.push(init.body ?? "");
    return Promise.resolve({
      status: 200,
      text: () =>
        Promise.resolve(`{"id":"${CHECKOUT_ID}","link":"${CHECKOUT_LINK}"}`),
    });
  };
  const port = createAsaasPort({
    apiKey: "$aact_hmlg_FAKE_TEST_KEY",
    appBaseUrl: "https://app.example.test",
    baseUrl: "https://api-sandbox.asaas.com/v3",
    fetch,
    randomUuid: () => "3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b",
    timeoutMs: 5000,
  });
  await port.prepareSubscription({
    amount: "24.90",
    cycleMonths,
    firstChargeOn: "2026-11-02",
  });
  return JSON.parse(bodies[0] ?? "");
}

describe("prepareSubscription: what the payer reads on Asaas's page", () => {
  it("gives one hour to finish the checkout", async () => {
    expect((await checkoutBodyFor(1)).minutesToExpire).toBe(60);
  });

  it.each([
    [1, "Polaris Pro mensal"],
    [6, "Polaris Pro semestral"],
    [12, "Polaris Pro anual"],
  ] as const)("names the %i-month plan %j", async (months, name) => {
    const [item] = (await checkoutBodyFor(months)).items;
    expect(item.name).toBe(name);
  });

  it("charges one unit of the plan", async () => {
    const { items } = await checkoutBodyFor(1);
    expect(items).toHaveLength(1);
    expect(items[0].quantity).toBe(1);
  });
});

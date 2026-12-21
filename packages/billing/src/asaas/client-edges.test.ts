import { describe, expect, it } from "vitest";
import type { FetchInit, FetchLike } from "../http";
import { ProviderRejectedError } from "../provider-port";
import { createAsaasClient } from "./client";

const CHECKOUT = "7a1d5c20-3b4e-4f60-9a8b-0c1d2e3f4a5b";

function clientAnswering(status: number) {
  const inits: FetchInit[] = [];
  const fetch: FetchLike = (_url, init) => {
    inits.push(init);
    return Promise.resolve({ status, text: () => Promise.resolve("{}") });
  };
  const client = createAsaasClient({
    apiKey: "$aact_hmlg_FAKE_TEST_KEY",
    baseUrl: "https://api-sandbox.asaas.com/v3",
    fetch,
    timeoutMs: 5000,
  });
  return { client, inits };
}

describe("createAsaasClient edges", () => {
  it("never follows a redirect, so the key stays with Asaas", async () => {
    const { client, inits } = clientAnswering(200);
    await client.cancelCheckout(CHECKOUT);
    await client.getPayment("pay_abc123");
    expect(inits.map((init) => init.redirect)).toEqual(["manual", "manual"]);
  });

  it.each([300, 301, 302, 307])("rejects the status %i", async (status) => {
    const { client } = clientAnswering(status);
    const error = await client.getSubscription("sub_abc123").catch((e) => e);
    expect(error).toBeInstanceOf(ProviderRejectedError);
    expect((error as ProviderRejectedError).status).toBe(status);
  });
});

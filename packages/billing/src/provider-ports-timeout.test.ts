import { afterEach, describe, expect, it, vi } from "vitest";
import type { FetchInit } from "./http";
import { billingProviderPortOf } from "./provider-ports";

const bindings = {
  ASAAS_API_KEY: "$aact_hmlg_fake",
  ASAAS_BASE_URL: "https://api-sandbox.asaas.com/v3",
  BETTER_AUTH_BASE_URL: "https://app.example.test",
  WOOVI_APP_ID: "fake-app-id",
  WOOVI_BASE_URL: "https://api.woovi-sandbox.com",
};

const resources = {
  asaas: "c6d42a6f-0000-4000-8000-000000000001",
  woovi: btoa("PaymentSubscription:0123456789abcdef01234567"),
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe.each(["asaas", "woovi"] as const)(
  "a command of the %s port gives up after 8 s (ADR 0101)",
  (provider) => {
    it.each([
      ["without a caller's signal", undefined],
      [
        "with a caller's signal that never aborts",
        new AbortController().signal,
      ],
    ])("%s", async (_name, signal) => {
      // stands for the timer of the client, so the test fires it instead of waiting
      const timer = new AbortController();
      const timeout = vi
        .spyOn(AbortSignal, "timeout")
        .mockReturnValue(timer.signal);
      const seen: AbortSignal[] = [];
      const port = billingProviderPortOf(bindings, provider, {
        fetch: (_url: string, init: FetchInit) => {
          seen.push(init.signal);
          return Promise.resolve({
            status: 404,
            text: () => Promise.resolve("{}"),
          });
        },
        ...(signal ? { signal } : {}),
      });

      await port
        .hasSubscription(resources[provider], null)
        .catch(() => undefined);

      expect(timeout).toHaveBeenCalledWith(8000);
      expect(seen[0]?.aborted).toBe(false);
      timer.abort();
      expect(seen[0]?.aborted).toBe(true);
    });
  }
);

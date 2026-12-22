import type { FetchLike } from "@polaris/billing/http";
import {
  ProviderNotConfiguredError,
  ProviderRejectedError,
} from "@polaris/billing/provider-port";
import { logger } from "@polaris/observability/logger";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkerBindings } from "../environment";
import { billingProviderAdapters } from "./adapters";
import { createAsaasAdapter } from "./asaas-adapter";

const NOW = new Date("2026-10-27T02:30:00.000Z");
const EVENT_ID = "evt_0123456789abcdef0123456789abcdef&100000001";
const API_KEY = "$aact_hmlg_FAKE_TEST_KEY";

const token = (length: number) => "t".repeat(length);

const bindingsWith = (overrides: Record<string, unknown> = {}) =>
  ({
    ASAAS_API_KEY: API_KEY,
    ASAAS_BASE_URL: "https://api-sandbox.asaas.com/v3",
    ASAAS_WEBHOOK_TOKEN: token(32),
    ...overrides,
  }) as unknown as WorkerBindings;

const paymentBody = JSON.stringify({
  dateCreated: "2026-10-26 23:30:00",
  event: "PAYMENT_CONFIRMED",
  id: EVENT_ID,
  payment: { id: "pay_fake0000000001" },
});

const ignoredBody = JSON.stringify({
  dateCreated: "2026-10-26 23:30:00",
  event: "PAYMENT_CREATED",
  id: EVENT_ID,
  payment: { id: "pay_fake0000000001" },
});

function answering(status: number) {
  const calls: string[] = [];
  const fetch: FetchLike = (url) => {
    calls.push(url);
    return Promise.resolve({ status, text: () => Promise.resolve("{}") });
  };
  return { calls, fetch };
}

async function parse(
  bindings: WorkerBindings,
  presented: string,
  rawBody: string,
  fetch: FetchLike
) {
  return await createAsaasAdapter({ fetch }).parse({
    bindings,
    headers: new Headers({ "asaas-access-token": presented }),
    rawBody,
  });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("the minimum length of the webhook tokens, to the character", () => {
  it("a token of exactly 32 characters is configured and works", async () => {
    const api = answering(200);

    await expect(
      parse(bindingsWith(), token(32), ignoredBody, api.fetch)
    ).resolves.toEqual([]);
  });

  it("a token of 31 characters is not configured: never an answer 200", async () => {
    const api = answering(200);

    await expect(
      parse(
        bindingsWith({ ASAAS_WEBHOOK_TOKEN: token(31) }),
        token(31),
        ignoredBody,
        api.fetch
      )
    ).rejects.toBeInstanceOf(ProviderNotConfiguredError);
    expect(api.calls).toEqual([]);
  });

  it("a rotation token of one character is refused, it is not ignored", async () => {
    const api = answering(200);

    await expect(
      parse(
        bindingsWith({ ASAAS_WEBHOOK_TOKEN_NEXT: "x" }),
        token(32),
        ignoredBody,
        api.fetch
      )
    ).rejects.toBeInstanceOf(ProviderNotConfiguredError);
  });
});

describe("what the adapter does with the answer of the Asaas API", () => {
  it.each([401, 403])(
    "a refused key (%i) raises the key alert with its status and is thrown as the provider's rejection",
    async (status) => {
      const error = vi
        .spyOn(logger, "error")
        .mockImplementation(() => undefined);
      const api = answering(status);

      const failure = await parse(
        bindingsWith(),
        token(32),
        paymentBody,
        api.fetch
      ).catch((caught: unknown) => caught);

      expect(failure).toBeInstanceOf(ProviderRejectedError);
      expect((failure as ProviderRejectedError).status).toBe(status);
      expect(error).toHaveBeenCalledExactlyOnceWith(
        "billing_provider_rejected",
        {
          httpStatus: status,
          provider: "asaas",
          providerEventId: EVENT_ID,
        }
      );
    }
  );

  it("any other refusal reaches the route as it came, without the key alert", async () => {
    const error = vi.spyOn(logger, "error").mockImplementation(() => undefined);
    const api = answering(400);

    const failure = await parse(
      bindingsWith(),
      token(32),
      paymentBody,
      api.fetch
    ).catch((caught: unknown) => caught);

    expect(failure).toBeInstanceOf(ProviderRejectedError);
    expect((failure as ProviderRejectedError).status).toBe(400);
    expect(error).not.toHaveBeenCalled();
  });
});

describe("the registry of the provider adapters", () => {
  it("cannot be changed at run time", () => {
    expect(Object.isFrozen(billingProviderAdapters)).toBe(true);
  });
});

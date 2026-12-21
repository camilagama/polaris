import { describe, expect, it, vi } from "vitest";
import { ProviderResponseMalformedError } from "../provider-port";
import type { WooviClient } from "./client";
import { alignWooviCustomer, WooviCustomerMismatchError } from "./customer";

const KEY = "polaris-payer-0123456789abcdef0123456789abcdef";
const PAYER = {
  correlationId: KEY,
  email: "pagador.teste@example.com",
  name: "Pagadora de Teste",
  taxId: "52998224725",
};

function clientFinding(found: unknown) {
  const spies = {
    cancelSubscription: vi.fn(),
    createCustomer: vi.fn(),
    createSubscription: vi.fn(),
    getCustomer: vi.fn(() => Promise.resolve(found)),
    getInstallment: vi.fn(),
    getSubscription: vi.fn(),
    listSubscriptionInstallments: vi.fn(),
    refundPix: vi.fn(),
  };
  return { client: spies as unknown as WooviClient, spies };
}

const stored = (overrides: Record<string, unknown> = {}) => ({
  correlationID: KEY,
  email: PAYER.email,
  name: PAYER.name,
  taxID: { taxID: PAYER.taxId, type: "BR:CPF" },
  ...overrides,
});

describe("alignWooviCustomer: edges of the comparison and of the customer read back", () => {
  it("a name that differs by a space is another name, not the same typed twice", async () => {
    const { client, spies } = clientFinding(
      stored({ name: "PagadoradeTeste" })
    );

    await expect(alignWooviCustomer(client, PAYER)).rejects.toBeInstanceOf(
      WooviCustomerMismatchError
    );
    expect(spies.createCustomer).not.toHaveBeenCalled();
  });

  it("a customer whose document is null is a malformed answer", async () => {
    const { client } = clientFinding(stored({ taxID: null }));

    await expect(alignWooviCustomer(client, PAYER)).rejects.toBeInstanceOf(
      ProviderResponseMalformedError
    );
  });

  it("a customer with no e-mail key is a mismatch, as one with a null e-mail", async () => {
    const { email: _email, ...withoutEmail } = stored();
    const { client } = clientFinding(withoutEmail);

    await expect(alignWooviCustomer(client, PAYER)).rejects.toBeInstanceOf(
      WooviCustomerMismatchError
    );
  });

  it("an e-mail of only spaces is a TypeError before any call", async () => {
    const { client, spies } = clientFinding(stored());

    await expect(
      alignWooviCustomer(client, { ...PAYER, email: "   " })
    ).rejects.toThrow(TypeError);
    expect(spies.getCustomer).not.toHaveBeenCalled();
  });
});

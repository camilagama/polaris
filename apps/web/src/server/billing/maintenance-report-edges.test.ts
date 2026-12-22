import { ProviderNotConfiguredError } from "@polaris/billing/provider-port";
import type { BillingStore, RefundedRenewal } from "@polaris/db/billing-store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ports = vi.hoisted(() => ({
  cancel: { asaas: vi.fn(), woovi: vi.fn() },
  configured: new Set<string>(),
  reconciled: vi.fn(),
}));

vi.mock("@polaris/billing/provider-ports", () => ({
  billingProviderPortOf: (_bindings: unknown, provider: "asaas" | "woovi") => {
    if (!ports.configured.has(provider)) {
      throw new ProviderNotConfiguredError();
    }
    return { cancelRenewal: ports.cancel[provider], provider };
  },
}));

vi.mock("./commands", () => ({
  reconcileOrganization: ports.reconciled,
  settleUnclaimedTrials: vi.fn(),
}));

const { runBillingMaintenance, runRefundSafetyNet, runWooviReconciliation } =
  await import("./maintenance");

const now = new Date("2026-10-14T12:00:00.000Z");

beforeEach(() => {
  ports.configured.clear();
  ports.cancel.asaas.mockReset();
  ports.cancel.woovi.mockReset();
  ports.reconciled.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("a manutenção horária de cobrança com exatamente uma falha", () => {
  it("fica incompleta com uma só linha do varrimento que falhou", async () => {
    const store = {
      retryPending: vi.fn(() =>
        Promise.resolve({ failed: 0, processed: 0, scanned: 0, unresolved: 0 })
      ),
      sweepDue: vi.fn(() =>
        Promise.resolve({ failed: 1, scanned: 3, transitioned: 2 })
      ),
    } as unknown as BillingStore;

    await expect(runBillingMaintenance(store, now)).rejects.toThrow(
      "billing_maintenance_incomplete"
    );
  });
});

describe("a conciliação horária com a Woovi conta o que fez", () => {
  const bindings = {
    BETTER_AUTH_BASE_URL: "https://app.example.test",
    WOOVI_APP_ID: "fake",
    WOOVI_BASE_URL: "https://api.woovi-sandbox.com",
  };

  function wooviStore(organizations: string[]) {
    return {
      listReconcilableOrganizations: vi.fn(() =>
        Promise.resolve(organizations)
      ),
      processEvent: vi.fn(),
      readProviderLink: vi.fn(),
      recordEvent: vi.fn(),
    };
  }

  beforeEach(() => {
    ports.configured.add("woovi");
  });

  it("soma os fatos aplicados de todas as lojas, não só os da última", async () => {
    ports.reconciled
      .mockResolvedValueOnce({ applied: 2, failed: 0 })
      .mockResolvedValueOnce({ applied: 3, failed: 0 })
      .mockResolvedValueOnce({ applied: 1, failed: 0 });

    const report = await runWooviReconciliation(
      bindings,
      wooviStore(["org-1", "org-2", "org-3"]),
      now
    );

    expect(report).toMatchObject({ applied: 6, organizations: 3 });
  });

  it.each([
    [200, false],
    [201, true],
  ])(
    "com %i lojas devidas, truncated é %s (o lote é de 200)",
    async (due, truncated) => {
      ports.reconciled.mockResolvedValue({ applied: 0, failed: 0 });
      const organizations = Array.from(
        { length: due },
        (_unused, index) => `org-${index}`
      );

      const report = await runWooviReconciliation(
        bindings,
        wooviStore(organizations),
        now
      );

      expect(report).toMatchObject({
        organizations: Math.min(due, 200),
        truncated,
      });
    }
  );
});

describe("a rede de segurança de reembolsos", () => {
  const renewal = (provider: "asaas" | "woovi"): RefundedRenewal => ({
    attempt: 1,
    organizationId: "0b8f7a8e-5f4c-4c33-9d0e-1d2a3b4c5d6e",
    provider,
    providerRef: "chk-1",
    providerSubscriptionId: "sub_1",
    reason: "refund",
  });

  function netStore() {
    return {
      rearmRefundedRenewals: vi.fn(
        (_input: { cancel: (renewal: RefundedRenewal) => Promise<string> }) =>
          Promise.resolve({ exhausted: 0, failed: 0, rearmed: 0, scanned: 0 })
      ),
      recordPendingRefundIncidents: vi.fn(() => Promise.resolve(0)),
    };
  }

  it("sem provedor configurado, o relatório do rearme é todo zero", async () => {
    const store = netStore();

    const report = await runRefundSafetyNet({}, store, now);

    expect(store.rearmRefundedRenewals).not.toHaveBeenCalled();
    expect(report.providersNotConfigured).toEqual(["asaas", "woovi"]);
    expect(report.rearm).toEqual({
      exhausted: 0,
      failed: 0,
      rearmed: 0,
      scanned: 0,
    });
  });

  it.each(["asaas", "woovi"] as const)(
    "cancela a renovação de %s só no porto do próprio provedor",
    async (provider) => {
      ports.configured.add("asaas");
      ports.configured.add("woovi");
      ports.cancel[provider].mockResolvedValue("cancelled");
      const store = netStore();

      await runRefundSafetyNet({}, store, now);
      const [input] = store.rearmRefundedRenewals.mock.calls[0] ?? [];
      await input?.cancel(renewal(provider));

      const other = provider === "asaas" ? "woovi" : "asaas";
      expect(ports.cancel[provider]).toHaveBeenCalledTimes(1);
      expect(ports.cancel[other]).not.toHaveBeenCalled();
    }
  );
});

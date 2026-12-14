// @vitest-environment happy-dom
import type { PaymentProfileReadModel } from "@polaris/contracts";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { lastPaymentKey } from "./last-payment-model";

const mocks = vi.hoisted(() => ({
  releaseProfiles: { current: null as null | ((profiles: unknown[]) => void) },
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    inventory: {
      listBalances: () => Promise.resolve({ entries: [], more: false }),
    },
    paymentProfile: {
      list: () =>
        new Promise((resolve) => {
          mocks.releaseProfiles.current = (profiles) => resolve({ profiles });
        }),
    },
  },
}));

const { SalePage } = await import("./sale-page");

const ORG = "0199c2d0-0000-7000-8000-00000000a001";
const ORGANIZATION = {
  id: ORG,
  name: "Loja de teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
} as never;
const PROFILE_ID = "44444444-4444-4444-8444-444444444444";
const NO_FEE = { fixedAmount: null, mode: "none", percentage: null } as const;

const PROFILE = {
  archivedAt: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  id: PROFILE_ID,
  name: "Maquininha Aurora",
  organizationId: ORG,
  rules: [
    {
      anticipationFee: NO_FEE,
      expectedSettlementDays: 30,
      id: "55555555-5555-4555-8555-555555555555",
      installmentPlan: "merchant",
      installments: 3,
      method: "credit_card",
      processingFee: {
        fixedAmount: null,
        mode: "percentage",
        percentage: "2.99",
      },
    },
  ],
  status: "active",
  updatedAt: "2026-01-01T00:00:00.000Z",
  version: 3,
} as PaymentProfileReadModel;

const STALE_MESSAGE =
  "A forma de receber escolhida não está na lista de formas de receber ativas. Escolha novamente.";

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.localStorage.setItem(
    lastPaymentKey(ORG),
    JSON.stringify({
      method: "credit_card",
      profile: { id: PROFILE_ID, version: 3 },
    })
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("a Nova venda de quem já vendeu no crédito, enquanto as formas de receber ainda carregam", () => {
  it("não marca a forma de receber como errada nem mostra o código dela; depois mostra o nome", async () => {
    render(
      <StaticOrganizationProvider organization={ORGANIZATION}>
        <SalePage />
      </StaticOrganizationProvider>
    );
    await screen.findByRole("radiogroup", { name: "Método de pagamento" });

    const field = document.getElementById("sale-profile");
    expect(field).not.toBeNull();
    expect(field?.getAttribute("aria-invalid")).toBeNull();
    expect(screen.queryByText(STALE_MESSAGE)).toBeNull();
    expect(field?.textContent).not.toContain(PROFILE_ID);

    await act(() => {
      mocks.releaseProfiles.current?.([PROFILE]);
      return Promise.resolve();
    });
    await waitFor(() => {
      expect(document.getElementById("sale-profile")?.textContent).toContain(
        "Maquininha Aurora"
      );
    });
    expect(
      document.getElementById("sale-profile")?.getAttribute("aria-invalid")
    ).toBeNull();
    expect(screen.queryByText(STALE_MESSAGE)).toBeNull();
  });
});

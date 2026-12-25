// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { planRead } from "../lib/plan-read";
import { ProductVariantConfigurationForm } from "./product-variants-form";
import { emptyConfigurationDraft } from "./product-variants-model";

const readPlan = vi.hoisted(() => vi.fn());

vi.mock("../lib/orpc", () => ({ orpcClient: { billing: { readPlan } } }));

const noop = () => undefined;

afterEach(async () => {
  await new Promise<void>((resolve) => {
    window.setTimeout(resolve, 0);
  });
  cleanup();
  planRead.clear();
  readPlan.mockReset();
});

describe("o foco da primeira combinação num toque dado assim que o aviso do plano aparece", () => {
  it("vai ao primeiro campo dela, não fica no botão", async () => {
    // a Free store close to the limit: the answer of the plan draws the form again, with the warning
    readPlan.mockResolvedValue({
      limits: { variants: 50 },
      state: "free",
      usage: { variants: 45 },
    });
    render(
      <StaticOrganizationProvider
        billingSelfService={true}
        organization={{
          id: "o1",
          name: "Loja",
          role: "owner",
          timezone: "UTC",
        }}
      >
        <ProductVariantConfigurationForm
          configuration={{
            configured: false,
            options: [],
            productVersion: 1,
            variants: [],
          }}
          // no row yet: a row carries a select, which makes React run the pending effects by itself
          draft={{
            ...emptyConfigurationDraft,
            selectedOptions: ["color"],
            valueLines: {
              ...emptyConfigurationDraft.valueLines,
              color: "Azul",
            },
          }}
          onConfigured={noop}
          onConflict={noop}
          onDraftChange={noop}
          onSkuCleared={noop}
          organizationId="o1"
          product={{ id: "p1" } as ProductReadModel}
        />
      </StaticOrganizationProvider>
    );
    // The tap goes inside the callback: `waitFor` runs it in the microtask after React's commit, ahead of the passive effects that commit left pending.
    await waitFor(() => {
      screen.getByRole("link", { name: "Conhecer o Pro" });
      screen.getByRole("button", { name: "Adicionar combinação" }).click();
    });
    await waitFor(() => {
      const added = screen.getByRole("group", { name: "Combinação 1" });
      expect(added.contains(document.activeElement)).toBe(true);
    });
  });
});

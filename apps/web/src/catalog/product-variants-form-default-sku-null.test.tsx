// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { ProductVariantConfigurationForm } from "./product-variants-form";
import { emptyConfigurationDraft } from "./product-variants-model";

vi.mock("../lib/orpc", () => ({
  orpcClient: { billing: { readPlan: vi.fn() }, product: {} },
}));

const CLEAR_BUTTON = /Limpar SKU/;
const COLOR_OPTION = /cor/i;
const WARNING = /Limpe o SKU da variante padrão antes de configurar opções/;

const noop = () => undefined;

const show = (sku: string | null) =>
  render(
    <StaticOrganizationProvider
      billingSelfService={false}
      organization={{ id: "o1", name: "Loja", role: "owner", timezone: "UTC" }}
    >
      <ProductVariantConfigurationForm
        configuration={{
          configured: false as const,
          options: [],
          productVersion: 1,
          variants: [
            {
              id: "v1",
              isDefault: true,
              listPrice: null,
              position: null,
              sku,
              values: [],
            },
          ],
        }}
        draft={{ ...emptyConfigurationDraft, selectedOptions: ["color"] }}
        onConfigured={noop}
        onConflict={noop}
        onDraftChange={noop}
        onSkuCleared={noop}
        organizationId="o1"
        product={{ id: "p1" } as ProductReadModel}
      />
    </StaticOrganizationProvider>
  );

afterEach(cleanup);

describe("warning of the SKU of the default variant with an option checked", () => {
  it("does not appear when the default variant has no SKU", () => {
    show(null);
    expect(
      screen
        .getByRole("checkbox", { name: COLOR_OPTION })
        .getAttribute("aria-checked")
    ).toBe("true");
    expect(screen.queryByText(WARNING)).toBeNull();
    expect(screen.queryByRole("button", { name: CLEAR_BUTTON })).toBeNull();
  });

  it("appears when the default variant has a SKU", () => {
    show("ABC-123");
    expect(screen.getByText(WARNING)).toBeTruthy();
    expect(
      screen.getByRole("button", {
        name: 'Limpar SKU "ABC-123" da variante padrão',
      })
    ).toBeTruthy();
  });
});

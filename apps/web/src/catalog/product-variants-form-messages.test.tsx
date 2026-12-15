// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { ProductVariantConfigurationForm } from "./product-variants-form";
import {
  emptyConfigurationDraft,
  type VariantConfigurationDraft,
} from "./product-variants-model";

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    billing: { readPlan: vi.fn() },
    product: { configureVariants: vi.fn() },
  },
}));

const noop = () => undefined;

const SKU_WARNING =
  "Limpe o SKU da variante padrão antes de configurar opções: a configuração a substitui.";
const NOT_UNIQUE = "Cada combinação precisa ser única.";

const configuration = (sku: string | null) => ({
  configured: false as const,
  options: [],
  productId: "p1",
  productVersion: 1,
  variants: [
    {
      id: "v1",
      isDefault: true,
      listPrice: null,
      position: null,
      sku,
      values: [],
      version: 1,
    },
  ],
});

function draw(sku: string | null, draft: VariantConfigurationDraft) {
  return renderToStaticMarkup(
    <StaticOrganizationProvider
      billingSelfService={false}
      organization={{ id: "o1", name: "Loja", role: "owner", timezone: "UTC" }}
    >
      <ProductVariantConfigurationForm
        configuration={configuration(sku)}
        draft={draft}
        onConfigured={noop}
        onConflict={noop}
        onDraftChange={noop}
        onSkuCleared={noop}
        organizationId="o1"
        product={{ id: "p1" } as ProductReadModel}
      />
    </StaticOrganizationProvider>
  );
}

const withColor: VariantConfigurationDraft = {
  ...emptyConfigurationDraft,
  selectedOptions: ["color"],
  valueLines: { ...emptyConfigurationDraft.valueLines, color: "Azul\nVerde" },
};

describe("the warning about the SKU of the default variant", () => {
  it("is on screen once an option is checked, with the SKU that will be erased", () => {
    const markup = draw("ABC-123", withColor);

    expect(markup).toContain(SKU_WARNING);
    expect(markup).toContain("ABC-123");
  });

  it("is not on screen while no option is checked: there is nothing to replace yet", () => {
    const markup = draw("ABC-123", emptyConfigurationDraft);

    expect(markup).not.toContain(SKU_WARNING);
  });
});

describe("the sentence that a combination must be unique", () => {
  it("is on screen when two rows repeat the same combination", () => {
    const markup = draw(null, {
      ...withColor,
      variants: [{ values: { color: "Azul" } }, { values: { color: "Azul" } }],
    });

    expect(markup).toContain(NOT_UNIQUE);
  });

  it("is not on screen when the rows are two different combinations", () => {
    const markup = draw(null, {
      ...withColor,
      variants: [{ values: { color: "Azul" } }, { values: { color: "Verde" } }],
    });

    expect(markup).not.toContain(NOT_UNIQUE);
  });

  it("is not on screen when the rows are still missing their values", () => {
    const markup = draw(null, {
      ...withColor,
      variants: [{ values: {} }, { values: {} }],
    });

    expect(markup).not.toContain(NOT_UNIQUE);
  });
});

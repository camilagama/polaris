// @vitest-environment happy-dom
import type {
  ProductReadModel,
  ProductVariantConfigurationReadModel,
} from "@polaris/contracts";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { ProductVariantsPanel } from "./product-variants-panel";

const getVariants = vi.hoisted(() => vi.fn());

vi.mock("../lib/orpc", () => ({
  orpcClient: { product: { getVariants } },
}));

const SENTENCE_END =
  "Não dá para incluir, trocar nem remover combinações. SKU e preço podem mudar.";
const OLD_WORDS = [/vem depois/, /Por enquanto/, /de 50/];

const noop = () => undefined;

function variant(n: number) {
  return {
    id: `v${n}`,
    isDefault: false,
    listPrice: "50.00",
    sku: `CAM-${n}`,
    values: [{ optionName: "color", optionValueName: `Cor ${n}` }],
    version: 1,
  };
}

async function configuredSection(count: number) {
  getVariants.mockResolvedValue({
    configured: true,
    options: [],
    productVersion: 3,
    variants: Array.from({ length: count }, (_, index) => variant(index + 1)),
  } as unknown as ProductVariantConfigurationReadModel);
  render(
    <StaticOrganizationProvider
      organization={{ id: "o1", name: "Loja", role: "owner", timezone: "UTC" }}
    >
      <ProductVariantsPanel
        configurationDraft={null}
        focusVariantId={null}
        onConfigurationDraftChange={noop}
        onProductUpdated={noop}
        organizationId="o1"
        product={{ id: "p1" } as ProductReadModel}
      />
    </StaticOrganizationProvider>
  );
  return await screen.findByRole("region", { name: "Variantes cadastradas" });
}

afterEach(() => {
  cleanup();
  getVariants.mockReset();
});

describe("o texto de Variantes cadastradas", () => {
  it.each([
    [1, `1 variante. ${SENTENCE_END}`],
    [2, `2 variantes. ${SENTENCE_END}`],
    [4, `4 variantes. ${SENTENCE_END}`],
  ])("com %i, diz o que não muda e o que muda", async (count, text) => {
    const section = await configuredSection(count);
    expect(section.querySelector('[role="status"]')?.textContent).toBe(text);
  });

  it("não promete função futura nem sugere vagas até 50", async () => {
    const section = await configuredSection(4);
    for (const words of OLD_WORDS) {
      expect(section.textContent).not.toMatch(words);
    }
  });
});

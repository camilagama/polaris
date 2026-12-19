// @vitest-environment happy-dom
import type {
  ProductMediaAssetReadModel,
  ProductReadModel,
  ProductVariantConfigurationReadModel,
} from "@polaris/contracts";
import { cleanup, render, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { dialogTexts } from "./product-dialog";
import { ProductMediaList } from "./product-media-list";
import { ProductMediaPanel } from "./product-media-panel";
import { ProductVariantConfigurationForm } from "./product-variants-form";
import { emptyConfigurationDraft } from "./product-variants-model";

const listProductMedia = vi.hoisted(() => vi.fn());
const getVariants = vi.hoisted(() => vi.fn());
const readPlan = vi.hoisted(() => vi.fn());

vi.mock("../lib/media-upload", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/media-upload")>()),
  listProductMedia,
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: { billing: { readPlan }, product: { getVariants } },
}));

afterEach(() => {
  cleanup();
  listProductMedia.mockReset();
  getVariants.mockReset();
  readPlan.mockReset();
});

const CONFIGURE_NOTICE = /Configure as variantes do produto/;
const noop = () => undefined;
const NBSP = "\u00a0";
const organization = {
  id: "o1",
  name: "Loja",
  role: "owner" as const,
  timezone: "UTC",
};

const configuration = (configured: boolean) =>
  ({
    configured,
    options: [],
    productId: "p1",
    productVersion: 1,
    variants: [],
  }) as unknown as ProductVariantConfigurationReadModel;

function paragraphOf(text: string): HTMLElement {
  const found = screen.getByText(
    (_, node) => node?.tagName === "P" && node.textContent?.trim() === text
  );
  return found;
}

describe("palavra sozinha na última linha, na janela do produto", () => {
  it("a ajuda de imagens por combinação leva text-pretty", async () => {
    listProductMedia.mockResolvedValue({ media: [] });
    getVariants.mockResolvedValue(configuration(false));
    readPlan.mockResolvedValue({
      limits: { goals: 1, images: 5, variants: 10 },
      state: "free",
      usage: { goals: 0, images: 0, variants: 0 },
    });
    render(
      <StaticOrganizationProvider organization={organization}>
        <ProductMediaPanel
          organizationId="o1"
          product={{ id: "p1", name: "Camiseta" } as ProductReadModel}
        />
      </StaticOrganizationProvider>
    );
    await screen.findByText(CONFIGURE_NOTICE);
    const help = paragraphOf(
      "Configure as variantes do produto para associar imagens a combinações específicas."
    );
    expect(help.classList.contains("text-pretty")).toBe(true);
  });

  const form = (selectedOptions: ("color" | "size")[]) => (
    <StaticOrganizationProvider organization={organization}>
      <ProductVariantConfigurationForm
        configuration={configuration(false) as never}
        draft={{ ...emptyConfigurationDraft, selectedOptions }}
        onConfigured={noop}
        onConflict={noop}
        onDraftChange={noop}
        onSkuCleared={noop}
        organizationId="o1"
        product={{ id: "p1" } as ProductReadModel}
      />
    </StaticOrganizationProvider>
  );

  it("a abertura das variantes leva text-pretty", () => {
    render(form(["color"]));
    const intro = paragraphOf(
      "Marque as opções e monte as combinações. Só salva ao tocar em Salvar variantes."
    );
    expect(intro.classList.contains("text-pretty")).toBe(true);
  });

  it("a frase sem opção leva text-pretty, com o mesmo texto e o id que o leitor de tela usa", () => {
    render(form([]));
    const sentence = paragraphOf("Marque ao menos uma opção para começar.");
    expect(sentence.classList.contains("text-pretty")).toBe(true);
    expect(sentence.id).not.toBe("");
    const describing = document.querySelector(
      `[aria-describedby~="${sentence.id}"]`
    );
    expect(describing).not.toBeNull();
  });

  it("a data do cabeçalho do produto fica ligada a 'em' e lê igual com espaço comum", () => {
    const product = {
      updatedAt: "2026-10-14T12:00:00.000Z",
    } as ProductReadModel;
    const { description } = dialogTexts(product, false);
    expect(description).toBe(`Produto · atualizado em${NBSP}14/10/2026`);
    expect(description.replaceAll(NBSP, " ")).toBe(
      "Produto · atualizado em 14/10/2026"
    );
  });

  describe("a linha de cada imagem", () => {
    const asset = {
      assetId: "0199c2d0-0000-7000-8000-000000000010",
      byteSize: 300_000,
      contentType: "image/webp",
      createdAt: "2026-10-14T12:00:00.000Z",
      height: 800,
      position: 0,
      variantIds: [],
      width: 1000,
    } satisfies ProductMediaAssetReadModel;
    const html = renderToStaticMarkup(
      <ProductMediaList
        assets={[
          asset,
          { ...asset, position: 1 },
          { ...asset, byteSize: 1_200_000, position: 2 },
        ]}
        busy={false}
        confirm={null}
        onAsk={noop}
        onConfirm={noop}
        onKeep={noop}
        onMove={noop}
        organizationId="o1"
        productName="Camiseta lisa"
        running={null}
      />
    );

    it("liga o total a 'de' e a unidade ao número, sem mudar o texto lido", () => {
      expect(html).toContain(`Imagem 1 de${NBSP}3`);
      expect(html).toContain(`Imagem 2 de${NBSP}3`);
      expect(html).toContain(`1000 × 800 · 300${NBSP}KB`);
      expect(html).toContain(`1000 × 800 · 1,2${NBSP}MB`);
      expect(html.replaceAll(NBSP, " ")).toContain("Imagem 1 de 3");
      expect(html.replaceAll(NBSP, " ")).toContain("1000 × 800 · 300 KB");
      expect(html.replaceAll(NBSP, " ")).toContain("1000 × 800 · 1,2 MB");
    });

    it("deixa o alt da foto como era", () => {
      expect(html).toContain('alt="Camiseta lisa, imagem 1"');
      expect(html).not.toContain(`alt="Camiseta lisa, imagem 1${NBSP}`);
    });
  });
});

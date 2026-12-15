import type { ProductMediaAssetReadModel } from "@polaris/contracts";
import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ProductMediaList } from "./product-media-list";

const asset = (n: number, variantIds: string[] = []) =>
  ({
    assetId: `0199c2d0-0000-7000-8000-0000000000${10 + n}`,
    byteSize: 300_000 + n * 100_000,
    contentType: "image/webp",
    createdAt: "2026-10-14T12:00:00.000Z",
    height: 800,
    position: n,
    variantIds,
    width: 1000,
  }) satisfies ProductMediaAssetReadModel;

const noop = () => undefined;
type Props = ComponentProps<typeof ProductMediaList>;
const base: Props = {
  assets: [asset(0), asset(1, ["a", "b"]), asset(2)],
  busy: false,
  confirm: null,
  onAsk: noop,
  onConfirm: noop,
  onKeep: noop,
  onMove: noop,
  organizationId: "org",
  productName: "Camiseta lisa",
  running: null,
};
const render = (overrides: Partial<Props> = {}) =>
  renderToStaticMarkup(<ProductMediaList {...base} {...overrides} />);

const ASSOCIATED = /Associada a/g;

describe("a linha 'Associada a' das imagens de um produto", () => {
  it("só a imagem com variante diz a quantidade; as outras não têm linha", () => {
    const html = render();
    expect(html.match(ASSOCIATED)).toHaveLength(1);
    expect(html).toContain("Associada a 2 variantes");
    expect(html).not.toContain("Associada a 0");
  });

  it("sem nenhuma variante ligada, nenhuma imagem diz 'Associada a'", () => {
    const html = render({ assets: [asset(0), asset(1)] });
    expect(html).not.toContain("Associada a");
  });
});

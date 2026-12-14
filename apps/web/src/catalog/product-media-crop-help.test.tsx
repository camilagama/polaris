import { MAX_MEDIA_OUTPUT_EDGE } from "@polaris/domain/catalog/media";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { formatQuantity } from "@/lib/format";
import { ProductMediaCropField } from "./product-media-crop";

const HELP_PARAGRAPH = /<p[^>]*id="product-media-crop-help"[^>]*>(.*?)<\/p>/;
const NO_OP = () => undefined;

function renderHelp(): string {
  const markup = renderToStaticMarkup(
    <ProductMediaCropField
      adjusting={false}
      announcement=""
      crop={{ height: 1, width: 1, x: 0, y: 0 }}
      dimensions={{ height: 800, width: 1000 }}
      disabled={false}
      onKeyDown={NO_OP}
      onPointerCancel={NO_OP}
      onPointerDown={NO_OP}
      onPointerMove={NO_OP}
      onPointerUp={NO_OP}
      onToggleAdjusting={NO_OP}
      onUseFullImage={NO_OP}
      previewUrl="blob:preview"
    />
  );
  const match = markup.match(HELP_PARAGRAPH);
  if (!match?.[1]) {
    throw new Error("parágrafo de ajuda do recorte não renderizou");
  }
  return match[1];
}

describe("ajuda do recorte", () => {
  it("mostra a frase de sempre", () => {
    expect(renderHelp()).toBe(
      "A imagem é guardada com no máximo 1.200 px, na mesma proporção, e nunca é ampliada."
    );
  });

  it("lê o limite do domínio", () => {
    expect(renderHelp()).toContain(
      `${formatQuantity(MAX_MEDIA_OUTPUT_EDGE)} px`
    );
  });
});

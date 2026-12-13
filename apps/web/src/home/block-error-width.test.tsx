import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BlockError } from "./home-parts";

const noop = () => undefined;

describe("BlockError do Início", () => {
  it("não passa de 36 rem, com ou sem botão", () => {
    expect(
      renderToStaticMarkup(<BlockError message="Falhou." onRetry={noop} />)
    ).toContain("max-w-xl");
    expect(
      renderToStaticMarkup(<BlockError message="Falhou." onRetry={null} />)
    ).toContain("max-w-xl");
  });

  it("mantém a classe que quem chama acrescenta", () => {
    const html = renderToStaticMarkup(
      <BlockError className="mt-2" message="Falhou." onRetry={noop} />
    );
    expect(html).toContain("max-w-xl");
    expect(html).toContain("mt-2");
  });
});

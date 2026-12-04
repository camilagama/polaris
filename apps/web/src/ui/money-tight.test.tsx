import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/hidden-values", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/hidden-values")>()),
  useHiddenValues: () => [false, () => undefined],
}));

const { Money } = await import("./money");

const TIGHT = "[word-spacing:-0.35em]";

describe("Money em mono, o vão depois do R$", () => {
  it("fecha o espaço e os algarismos do valor que não é cortado nem de destaque", () => {
    const markup = renderToStaticMarkup(<Money text="R$ 24,90" />);
    expect(markup).toContain("tracking-tight");
    expect(markup).toContain(TIGHT);
    expect(markup).toContain(">R$ 24,90</span>");
  });

  it("deixa como estavam o valor de destaque, o cortado e o em frase", () => {
    for (const markup of [
      renderToStaticMarkup(<Money size="xl" text="R$ 24,90" />),
      renderToStaticMarkup(<Money split text="R$ 24,90" />),
      renderToStaticMarkup(<Money inline text="R$ 24,90" />),
    ]) {
      expect(markup).not.toContain(TIGHT);
    }
  });
});

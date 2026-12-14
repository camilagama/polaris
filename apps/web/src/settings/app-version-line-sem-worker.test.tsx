import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { BuildInfo } from "../pwa/sw";

const page: { build: BuildInfo | null } = { build: null };
vi.mock("../pwa/runtime", () => ({ getUpdateStore: () => null }));
vi.mock("../pwa/page-build", () => ({ readPageBuild: () => page.build }));

const { AppVersionLine } = await import("./app-version-line");

const BUILD: BuildInfo = {
  activatedAt: null,
  id: "5eb3afbc34eb",
  publishedAt: 1_797_220_818_000,
  seenAt: null,
  urgent: false,
  workerId: null,
};

describe("a linha da versão onde não há service worker", () => {
  it("diz a versão do build que a página carregou, sem 'atualizado em'", () => {
    page.build = BUILD;
    const html = renderToStaticMarkup(<AppVersionLine />);
    expect(html).toContain("Versão de 14/12, 01:00");
    expect(html).not.toContain("atualizado em");
    expect(html).not.toContain("não identificada");
  });

  it("sem hora de publicação, diz os 6 primeiros do id", () => {
    page.build = { ...BUILD, publishedAt: null };
    const html = renderToStaticMarkup(<AppVersionLine />);
    expect(html).toContain(">Versão 5eb3af</p>");
  });

  it("sem build nenhum na página, diz que a versão não foi identificada", () => {
    page.build = null;
    expect(renderToStaticMarkup(<AppVersionLine />)).toContain(
      "Versão não identificada"
    );
  });
});

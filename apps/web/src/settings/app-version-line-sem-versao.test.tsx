import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { NO_PENDING_WORK } from "../pwa/update-model";
import type { UpdateSnapshot } from "../pwa/update-store";

vi.mock("../pwa/runtime", () => ({ getUpdateStore: () => null }));

const { AppVersionLine, AppVersionLineView } = await import(
  "./app-version-line"
);

const WITHOUT_BUILD: UpdateSnapshot = {
  current: null,
  pending: null,
  swapping: false,
  work: NO_PENDING_WORK,
};

const ANCHOR = 'id="versao-do-app"';
const UNKNOWN = "Versão não identificada";

describe("a linha da versão, a que a Ajuda linka", () => {
  it("sem service worker a âncora existe e diz que a versão não foi identificada", () => {
    const html = renderToStaticMarkup(<AppVersionLine />);
    expect(html).toContain(ANCHOR);
    expect(html).toContain(UNKNOWN);
    expect(html).not.toContain("invisible");
  });

  it("sem versão lida, a linha diz que não foi identificada", () => {
    const html = renderToStaticMarkup(
      <AppVersionLineView snapshot={WITHOUT_BUILD} />
    );
    expect(html).toContain(ANCHOR);
    expect(html).toContain(UNKNOWN);
  });

  it("enquanto a página lê a build, a âncora fica e o texto não aparece nem é lido", () => {
    const html = renderToStaticMarkup(
      <AppVersionLineView reading snapshot={WITHOUT_BUILD} />
    );
    expect(html).toContain(ANCHOR);
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain("invisible");
  });
});

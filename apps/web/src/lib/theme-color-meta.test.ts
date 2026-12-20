// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { applyTheme } from "./theme";

const LIGHT_SCHEME = "(prefers-color-scheme: light)";
const DARK_SCHEME = "(prefers-color-scheme: dark)";
const originalMatchMedia = window.matchMedia;

/** The two metas of index.html: each one its own `data-tema` and the media it has before any choice. */
function addThemeColorMetas() {
  const metas = {} as Record<"claro" | "escuro", HTMLMetaElement>;
  for (const [tema, media] of [
    ["claro", LIGHT_SCHEME],
    ["escuro", DARK_SCHEME],
  ] as const) {
    const meta = document.createElement("meta");
    meta.setAttribute("name", "theme-color");
    meta.setAttribute("data-tema", tema);
    meta.media = media;
    document.head.append(meta);
    metas[tema] = meta;
  }
  return metas;
}

beforeEach(() => {
  document.head.replaceChildren();
  document.documentElement.classList.remove("dark");
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: () => ({ matches: false }),
    writable: true,
  });
});

afterEach(() => {
  document.head.replaceChildren();
  document.documentElement.classList.remove("dark");
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: originalMatchMedia,
    writable: true,
  });
});

describe("a cor da barra do navegador (as metas theme-color do index.html)", () => {
  it("com o tema Claro, só a meta clara vale; com o Escuro, só a escura", () => {
    const metas = addThemeColorMetas();

    applyTheme("claro");
    expect(metas.claro.media).toBe("all");
    expect(metas.escuro.media).toBe("not all");

    applyTheme("escuro");
    expect(metas.claro.media).toBe("not all");
    expect(metas.escuro.media).toBe("all");
  });

  it("com o Automático, cada meta volta a seguir o seu esquema, depois de uma escolha", () => {
    const metas = addThemeColorMetas();
    applyTheme("escuro");

    applyTheme("sistema");

    expect(metas.claro.media).toBe(LIGHT_SCHEME);
    expect(metas.escuro.media).toBe(DARK_SCHEME);
  });

  it("só mexe nas metas theme-color que têm data-tema", () => {
    const metas = addThemeColorMetas();
    const plain = document.createElement("meta");
    plain.setAttribute("name", "theme-color");
    plain.media = "(min-width: 1px)";
    const other = document.createElement("meta");
    other.setAttribute("name", "viewport");
    other.setAttribute("data-tema", "escuro");
    other.media = "(min-width: 2px)";
    document.head.append(plain, other);

    applyTheme("claro");

    expect(metas.claro.media).toBe("all");
    expect(plain.media).toBe("(min-width: 1px)");
    expect(other.media).toBe("(min-width: 2px)");
  });
});

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { NEW_TAB_HINT, NewTabHint } from "./new-tab-hint";

describe("NewTabHint", () => {
  it("diz a frase só ao leitor de tela, entre parênteses e com um espaço antes", () => {
    expect(NEW_TAB_HINT).toBe("abre em outra aba");
    expect(renderToStaticMarkup(<NewTabHint />)).toBe(
      '<span class="sr-only"> (abre em outra aba)</span>'
    );
  });
});

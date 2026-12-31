import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ListTotalFooter } from "./list-total-footer";

const STACKED_HIDDEN = "@max-[18.999rem]:hidden";
const LINE_AFTER_LABEL = /Total na tela<\/p><p class="([^"]*)">/;

/** The classes of the line that follows the label, where the count is written. */
function countLineClasses(count?: string): string[] {
  const html = renderToStaticMarkup(
    <ListTotalFooter count={count} value="R$ 175,00" />
  );
  const line = LINE_AFTER_LABEL.exec(html);
  expect(line).not.toBeNull();
  return (line?.[1] ?? "").split(" ");
}

describe("ListTotalFooter: a linha da contagem", () => {
  it("lista sem contagem (propriedade ausente): empilhado, a linha não ocupa espaço", () => {
    expect(countLineClasses()).toContain(STACKED_HIDDEN);
  });

  it("contagem ainda não lida (texto vazio): a linha segue guardada, também empilhado", () => {
    const classes = countLineClasses("");
    expect(classes).toContain("min-h-5");
    expect(classes).not.toContain(STACKED_HIDDEN);
    expect(classes).not.toContain("hidden");
  });

  it("lado a lado, a lista sem contagem guarda a linha como antes", () => {
    const classes = countLineClasses();
    expect(classes).toContain("min-h-5");
    expect(classes).not.toContain("hidden");
    expect(classes.filter((name) => name.endsWith(":hidden"))).toEqual([
      STACKED_HIDDEN,
    ]);
  });
});

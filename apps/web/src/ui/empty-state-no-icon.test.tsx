import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EmptyState } from "./empty-state";

// The pieces of an empty state are spaced by a flex gap, so a box with nothing in it still pushes the sentence.
const BOX_WITH_NOTHING = /<div[^>]*><\/div>/;

describe("the empty state without an icon", () => {
  it.each([
    ["in a card", <EmptyState key="card" title="Nada aqui." />],
    ["bare", <EmptyState bare key="bare" title="Nada aqui." />],
    [
      "with support, after a read",
      <EmptyState afterRead key="read" support="Uma linha." title="A frase." />,
    ],
  ])("leaves no box with nothing in it %s", (_place, element) => {
    expect(renderToStaticMarkup(element)).not.toMatch(BOX_WITH_NOTHING);
  });
});

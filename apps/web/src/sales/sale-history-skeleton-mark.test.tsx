import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { RowSkeleton } from "@/ui/skeleton";
import historyList from "./sale-history-list.tsx?raw";

const REAL_INITIALS = /<RowInitials className="([^"]+)">/;
const SKELETON_MARK = /class="([^"]*)" data-slot="skeleton"/;
const WHITESPACE = /\s+/;
const SKELETON_ROOT =
  /^<div class="[^"]*@container[^"]*" data-slot="row-skeleton"/;
const DISPLAY_WHEN_SHOWN = /:(block|grid)$/;

function visibility(classes: string): string[] {
  return classes
    .split(WHITESPACE)
    .filter(
      (name) =>
        name === "hidden" ||
        name.startsWith("min-[22.5rem]:") ||
        name.startsWith("@max-[17.9rem]:")
    )
    .map((name) => name.replace(DISPLAY_WHEN_SHOWN, ":show"));
}

describe("a marca do esqueleto do Histórico e a RowInitials da linha real", () => {
  const skeleton = renderToStaticMarkup(<RowSkeleton mark="circle-from-360" />);

  it("têm as mesmas classes de visibilidade: escondida, aparece a partir de 22,5 rem de janela e some em contêiner menor que 17,9 rem", () => {
    const real = REAL_INITIALS.exec(historyList)?.[1];
    const mark = SKELETON_MARK.exec(skeleton)?.[1];
    expect(real).toBeDefined();
    expect(mark).toBeDefined();
    expect(visibility(real ?? "")).toEqual([
      "@max-[17.9rem]:hidden",
      "hidden",
      "min-[22.5rem]:show",
    ]);
    expect(visibility(mark ?? "").sort()).toEqual(
      visibility(real ?? "").sort()
    );
  });

  it("a raiz do esqueleto é o contêiner do corte, e só a marca do Histórico a tem", () => {
    expect(skeleton).toMatch(SKELETON_ROOT);
    expect(renderToStaticMarkup(<RowSkeleton />)).not.toContain("@container");
    expect(renderToStaticMarkup(<RowSkeleton mark="none" />)).not.toContain(
      "@container"
    );
  });
});

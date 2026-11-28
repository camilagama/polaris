import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Badge } from "./badge";

const CLASS = /<span[^>]*class="([^"]*)"/;
const BADGE_OPEN = /<Badge\b[^>]*>/g;
const HAND_WRITTEN_WRAP = /whitespace-normal/;
const WRAP_PROP = /<Badge\b[^>]*\bwrap\b/;
const BADGE_CLASS_NAME = /className=(?:"([^"]*)"|\{([^}]*)\})/;

const PLAIN_OUTLINE =
  "group/badge focus-ring inline-flex h-5 w-fit shrink-0 items-center justify-center gap-1 overflow-hidden whitespace-nowrap rounded-full border px-2 font-medium text-xs leading-none motion-full:transition-colors has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&>svg]:pointer-events-none [&>svg]:size-3! border-border bg-card text-foreground";

const WRAPPING_SCREENS = [
  "../catalog/product-import/import-rows-table.tsx",
  "../dashboard/result-cards.tsx",
  "../subscription/subscription-waiting.tsx",
];

function classAttribute(markup: string) {
  return (CLASS.exec(markup)?.[1] ?? "").replaceAll("&amp;", "&").replaceAll("&gt;", ">");
}

function classesOf(markup: string) {
  return classAttribute(markup).split(" ");
}

function wrapBadgesWithHandWrittenClass(source: string) {
  return (source.match(BADGE_OPEN) ?? []).filter((tag) => {
    const className = BADGE_CLASS_NAME.exec(tag);
    return HAND_WRITTEN_WRAP.test(className?.[1] ?? className?.[2] ?? "");
  });
}

describe("Badge", () => {
  it("without wrap keeps the one-line pill exactly as before", () => {
    const html = renderToStaticMarkup(<Badge>Pronto</Badge>);
    expect(classAttribute(html)).toBe(PLAIN_OUTLINE);
    expect(html).toContain('data-slot="badge"');
  });

  it("with wrap breaks into lines inside its own box with the label corner", () => {
    const classes = classesOf(
      renderToStaticMarkup(<Badge wrap>Aguardando a aprovação</Badge>)
    );
    for (const wanted of [
      "h-auto",
      "min-h-5",
      "max-w-full",
      "overflow-visible",
      "whitespace-normal",
      "rounded-xl",
      "py-px",
      "text-left",
      "leading-tight",
    ]) {
      expect(classes).toContain(wanted);
    }
    for (const gone of [
      "h-5",
      "overflow-hidden",
      "whitespace-nowrap",
      "rounded-full",
      "leading-none",
    ]) {
      expect(classes).not.toContain(gone);
    }
  });

  it("wrap keeps the variant colors", () => {
    const html = renderToStaticMarkup(
      <Badge variant="warning" wrap>
        estimativa incompleta
      </Badge>
    );
    expect(classesOf(html)).toContain("text-warning");
  });

  it("the screens with a long badge use wrap, not a hand-written class", () => {
    for (const file of WRAPPING_SCREENS) {
      const source = readFileSync(
        fileURLToPath(new URL(file, import.meta.url)),
        "utf8"
      );
      expect(source, file).toMatch(WRAP_PROP);
      expect(wrapBadgesWithHandWrittenClass(source), file).toEqual([]);
    }
  });

  it("the guard fails on a Badge that writes whitespace-normal by hand", () => {
    expect(
      wrapBadgesWithHandWrittenClass(
        '<Badge className="h-auto whitespace-normal" variant="warning">x</Badge>'
      )
    ).toHaveLength(1);
    expect(
      wrapBadgesWithHandWrittenClass(
        "<Badge className={`whitespace-normal`}>x</Badge>"
      )
    ).toHaveLength(1);
    expect(wrapBadgesWithHandWrittenClass("<Badge wrap>x</Badge>")).toEqual([]);
  });
});

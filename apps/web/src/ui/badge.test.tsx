import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Badge } from "./badge";

const CLASS = /<span[^>]*class="([^"]*)"/;

const PLAIN_OUTLINE =
  "group/badge focus-ring inline-flex h-5 w-fit shrink-0 items-center justify-center gap-1 overflow-hidden whitespace-nowrap rounded-full border px-2 font-medium text-xs leading-none motion-full:transition-colors has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&>svg]:pointer-events-none [&>svg]:size-3! border-border bg-card text-foreground";

const HTML_ESCAPES: Record<string, string> = { "&": "&amp;", ">": "&gt;" };
const HTML_SPECIAL = /[&>]/g;

function classAttribute(markup: string) {
  return CLASS.exec(markup)?.[1] ?? "";
}

function classesOf(markup: string) {
  return classAttribute(markup).split(" ");
}

describe("Badge", () => {
  it("without wrap keeps the one-line pill exactly as before", () => {
    const html = renderToStaticMarkup(<Badge>Pronto</Badge>);
    expect(classAttribute(html)).toBe(
      PLAIN_OUTLINE.replace(HTML_SPECIAL, (char) => HTML_ESCAPES[char] ?? char)
    );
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
});

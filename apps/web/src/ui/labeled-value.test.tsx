import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LabeledValue } from "./labeled-value";

const WRAPPER = /^<div class="([^"]*)">/;
const TERM = /<dt class="([^"]*)">([^<]*)<\/dt>/;
const DETAILS = /<dd class="([^"]*)">(.*)<\/dd>/;

function render(label: string, className?: string) {
  return renderToStaticMarkup(
    <dl>
      <LabeledValue className={className} label={label}>
        <span data-testid="value">R$ 10,00</span>
      </LabeledValue>
    </dl>
  );
}

function classesOf(attribute: string | undefined) {
  return (attribute ?? "").split(" ");
}

describe("LabeledValue", () => {
  it("prints the label in a dt and the children in a dd, label first", () => {
    const html = render("Preço");
    const term = TERM.exec(html);
    const details = DETAILS.exec(html);
    expect(term?.[2]).toBe("Preço");
    expect(details?.[2]).toBe('<span data-testid="value">R$ 10,00</span>');
    expect(html.indexOf("<dt")).toBeLessThan(html.indexOf("<dd"));
  });

  it("sets the label at 13 px in the muted colour", () => {
    const term = TERM.exec(render("Preço"));
    expect(classesOf(term?.[1])).toEqual([
      "text-muted-foreground",
      "text-support",
    ]);
  });

  it("lets a long value break anywhere instead of overflowing", () => {
    const details = DETAILS.exec(render("Preço"));
    expect(details?.[1]).toBe("[overflow-wrap:anywhere]");
  });

  it("stacks the pair in a shrinkable grid and appends the caller's classes", () => {
    const wrapper = WRAPPER.exec(
      renderToStaticMarkup(
        <LabeledValue className="col-span-2" label="Preço">
          10
        </LabeledValue>
      )
    );
    expect(classesOf(wrapper?.[1])).toEqual([
      "grid",
      "min-w-0",
      "content-start",
      "gap-0.5",
      "col-span-2",
    ]);
  });
});

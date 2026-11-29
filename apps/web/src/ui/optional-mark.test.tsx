import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { OptionalMark } from "./optional-mark";

describe("OptionalMark", () => {
  it("is the muted, regular-weight word and nothing else", () => {
    expect(renderToStaticMarkup(<OptionalMark />)).toBe(
      '<span class="font-normal text-muted-foreground">Opcional</span>'
    );
  });

  it("stays in the reading order of the label, never hidden from the reader", () => {
    const html = renderToStaticMarkup(<OptionalMark />);
    expect(html).not.toContain("aria-hidden");
    expect(html).not.toContain("sr-only");
  });

  it("leaves the space before it to the caller", () => {
    const html = renderToStaticMarkup(
      <label htmlFor="x">
        Motivo <OptionalMark />
      </label>
    );
    expect(html).toContain("Motivo <span");
  });
});

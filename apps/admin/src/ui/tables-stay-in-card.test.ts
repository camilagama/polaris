import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * The list of falhas de envio and the list of data requests stay inside their card in a window of middle width. Only a
 * browser measures that; here, the rules of the sheet that do it. What the two views write for the rules to apply is in
 * `ui/views/tables-stay-in-card.test.ts`.
 */

const sheet = readFileSync(
  new URL("../../ui/admin.css", import.meta.url),
  "utf8"
);

/** What is inside the braces of the first `@container` with exactly this condition. */
function containerBlock(condition: string): string {
  const opening = `@container ${condition} {`;
  const start = sheet.indexOf(opening);
  if (start < 0) {
    return "";
  }
  let depth = 1;
  let at = start + opening.length;
  while (depth > 0 && at < sheet.length) {
    if (sheet[at] === "{") {
      depth += 1;
    } else if (sheet[at] === "}") {
      depth -= 1;
    }
    at += 1;
  }
  return sheet.slice(start + opening.length, at - 1).replace(/\s+/g, " ");
}

describe("the rules that keep two lists inside their card", () => {
  it("stacks the list of falhas de envio up to a card of 51 rem", () => {
    const stacked = containerBlock("(width > 40rem) and (max-width: 51rem)");

    expect(stacked).toContain(
      ".grid.incident-list thead { position: absolute;"
    );
    expect(stacked).toContain(
      ".grid.incident-list th { width: 1px; max-width: 1px; padding: 0; overflow: hidden; }"
    );
    expect(stacked).toContain(".grid.incident-list tr { display: block;");
    expect(stacked).toContain(
      ".grid.incident-list code.subject { line-break: auto; }"
    );
    expect(stacked).toContain(
      ".grid.incident-list td { display: grid; grid-template-columns: 8rem minmax(0, 1fr);"
    );
    expect(stacked).toContain(
      ".grid.incident-list td::before { content: attr(data-label);"
    );
  });

  it("narrows the side padding of that list from there to 55 rem", () => {
    expect(containerBlock("(width > 51rem) and (width < 55rem)")).toContain(
      ".grid.incident-list th, .grid.incident-list td { padding-inline: 0.5rem; }"
    );
  });

  it("narrows the side padding of the data requests from 40 to 42 rem", () => {
    expect(containerBlock("(width > 40rem) and (width < 42rem)")).toContain(
      ".grid.privacy-list th, .grid.privacy-list td { padding-inline: 0.5rem; }"
    );
  });
});

import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

/**
 * The subject in the list of falhas de envio stays in whole words only where the card has room for the longest of them;
 * in a narrower table that width would push the table out of the card, and only a browser would show it.
 */

const sheet = readFileSync(
  new URL("../../ui/admin.css", import.meta.url),
  "utf8"
);

const WHOLE_WORDS_FROM_A_WIDE_CARD =
  /@container \(min-width: 48rem\) \{\s*\.grid\.incidents code\.subject \{\s*overflow-wrap: break-word;\s*\}\s*\}/;
const ANYWHERE_IN_A_TIGHT_TABLE =
  /@container \(width > 40rem\) and \(width < 48rem\) \{\s*\.grid\.incidents code\.subject \{\s*line-break: anywhere;\s*\}\s*\}/;
const RULE_FOR_THE_SUBJECT = /\.grid\.incidents code\.subject\b/g;

it("asks for whole words only from a card of 48 rem, and lets a tight table break anywhere", () => {
  expect(sheet).toMatch(WHOLE_WORDS_FROM_A_WIDE_CARD);
  expect(sheet).toMatch(ANYWHERE_IN_A_TIGHT_TABLE);
  expect(sheet.match(RULE_FOR_THE_SUBJECT)).toHaveLength(2);
});

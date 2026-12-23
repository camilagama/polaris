import { LEGAL_DOCUMENT_IDS } from "@polaris/domain/legal/legal-documents";
import { describe, expect, it } from "vitest";
import { currentLegalText } from "./legal-content";
import { LEGAL_PAGE_TITLES } from "./legal-routes";
import { parseMarkdown } from "./markdown";

describe("the title of each legal page", () => {
  it.each(LEGAL_DOCUMENT_IDS)(
    "%s is named like the heading of its own text",
    (document) => {
      const [heading] = parseMarkdown(currentLegalText(document));

      expect(heading).toMatchObject({
        level: 1,
        text: expect.stringContaining(LEGAL_PAGE_TITLES[document]),
      });
    }
  );
});

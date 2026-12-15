import { renderToStaticMarkup } from "react-dom/server";
import { createRef } from "react";
import { describe, expect, it } from "vitest";
import { REGISTRY_LIST_WIDTH } from "../catalog/screen-parts";
import { CustomersHeader } from "./customers-page-parts";

const TITLE_LINE = /<div class="([^"]*)" data-title-line=""/;
const noop = () => undefined;

describe("CustomersHeader", () => {
  it.each([true, false])(
    "draws the title line in the width of the list, with the button (%s) or without it",
    (withButton) => {
      const markup = renderToStaticMarkup(
        <CustomersHeader
          newButton={
            withButton
              ? { disabled: false, onClick: noop, ref: createRef() }
              : null
          }
        />
      );
      const line = TITLE_LINE.exec(markup);
      expect(line?.[1]?.split(" ")).toContain(REGISTRY_LIST_WIDTH);
    }
  );
});

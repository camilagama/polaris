import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Tabs, TabsList, TabsTrigger } from "@/ui/tabs";

/**
 * Only the segmented strip draws the sliding pill behind the open tab (`data-slot="tabs-indicator"`): the `line` tab
 * of a screen changes with no movement, and a pill under it would slide over the 2 px stroke.
 */
const INDICATOR = 'data-slot="tabs-indicator"';

const tabsOf = (variant: "line" | "segmented" | null = null) =>
  renderToStaticMarkup(
    <Tabs defaultValue="a">
      <TabsList aria-label="Partes" {...(variant === null ? {} : { variant })}>
        <TabsTrigger value="a">Resultado</TabsTrigger>
        <TabsTrigger value="b">Metas</TabsTrigger>
      </TabsList>
    </Tabs>
  );

describe("Tabs: the sliding pill belongs to the segmented strip only", () => {
  it("draws one pill in the segmented strip, the default one included", () => {
    for (const markup of [tabsOf(), tabsOf("segmented")]) {
      expect(markup.split(INDICATOR)).toHaveLength(2);
    }
  });

  it("draws no pill under the tabs of a screen (line)", () => {
    const markup = tabsOf("line");
    expect(markup).toContain('data-variant="line"');
    expect(markup).not.toContain(INDICATOR);
  });
});

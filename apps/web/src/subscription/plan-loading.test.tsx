import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PlanLoading } from "./subscription-parts";

const STATUS_REGION = /<div[^>]*role="status"/;
const BUSY = /aria-busy="true"/;
const HEADING = /<h[1-6]\b/;
const METER_ROWS = /<div[^>]*data-slot="meter-row-skeleton"[^>]*>/g;
const ONE_LINE_BOX = /class="(?:[^"]* )?min-h-4\.5(?: [^"]*)?"/;
const SKELETON_TAGS = /data-slot="skeleton"[^>]*>/g;

describe("PlanLoading", () => {
  const html = renderToStaticMarkup(<PlanLoading />);

  it("is a status region that says what it waits for, with no heading", () => {
    expect(html).toMatch(STATUS_REGION);
    expect(html).toContain("Carregando a assinatura…");
    expect(html).toMatch(BUSY);
    expect(html).not.toMatch(HEADING);
  });

  it("hides the shapes from the screen reader", () => {
    const skeletons = html.match(SKELETON_TAGS) ?? [];
    expect(skeletons.length).toBeGreaterThan(0);
    for (const tag of skeletons) {
      expect(tag).toContain('aria-hidden="true"');
    }
  });

  it("holds the header sentence as one line and the three limits as meter rows", () => {
    const meters = html.match(METER_ROWS) ?? [];
    expect(meters).toHaveLength(3);
    for (const tag of meters) {
      expect(tag).toContain('aria-hidden="true"');
    }
    const sentence = html.match(ONE_LINE_BOX);
    expect(sentence).not.toBeNull();
    expect(html).not.toContain("@min-[19.875rem]:min-h-4.5");
    expect(sentence?.index).toBeLessThan(
      html.indexOf('data-slot="meter-row-skeleton"')
    );
  });
});

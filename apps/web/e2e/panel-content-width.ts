/// <reference lib="dom" />
import type { Locator } from "@playwright/test";
import { expect } from "@playwright/test";

/** The most a button may differ from the width it is meant to fill, in pixels (sub-pixel rounding of the layout). */
const FULL_WIDTH_TOLERANCE = 2;

/** The width the text and the actions of a state panel have: the content box of its body, read from the computed style. */
function panelContentWidth(panel: Locator): Promise<number> {
  return panel.locator("[data-slot=card-content]").evaluate((body) => {
    const style = getComputedStyle(body);
    return (
      body.getBoundingClientRect().width -
      Number.parseFloat(style.paddingLeft) -
      Number.parseFloat(style.paddingRight) -
      Number.parseFloat(style.borderLeftWidth) -
      Number.parseFloat(style.borderRightWidth)
    );
  });
}

/** The action is as wide as the panel's content, not just close to it. */
export async function expectFullPanelWidth(
  action: Locator,
  panel: Locator,
  what: string
) {
  const box = await action.boundingBox();
  expect(box, `${what} existe`).not.toBeNull();
  const expected = await panelContentWidth(panel);
  expect(
    Math.abs((box?.width ?? Number.NaN) - expected),
    `${what}: largura ${box?.width} px, a do conteúdo do painel é ${expected} px`
  ).toBeLessThanOrEqual(FULL_WIDTH_TOLERANCE);
}

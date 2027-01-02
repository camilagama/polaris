import type { Page } from "@playwright/test";

/**
 * Panels, menus and popups open and close with CSS animations the page clock does not drive: wait two frames for the
 * animation the click started to be running, then for the page to have no finite one running. The endless ones (the
 * skeleton pulse) never stop and are not what the panel does, so they do not count.
 */
export async function waitForAnimationsToEnd(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      })
  );
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every(
        (animation) =>
          animation.playState !== "running" ||
          animation.effect?.getComputedTiming().iterations ===
            Number.POSITIVE_INFINITY
      )
  );
}

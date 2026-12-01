/// <reference lib="dom" />

import { expect, test } from "@playwright/test";
import { serve } from "./shell-server";

/** The content starts 32 px under the top of the panel at every width, so the title does not sit lower on a wide screen. */
const PAGE_TOP = "32px";

for (const width of [360, 760, 1024, 1280]) {
  test(`a ${width} px o conteúdo começa ${PAGE_TOP} abaixo do topo do painel`, async ({
    page,
  }) => {
    await page.setViewportSize({ height: 800, width });
    await serve(page);
    await page.goto("/ajuda");
    const main = page.locator("main#conteudo");
    await expect(main).toBeVisible();
    expect(
      await main.evaluate((element) => getComputedStyle(element).paddingTop)
    ).toBe(PAGE_TOP);
  });
}

// Only types from Playwright: `e2e-pwa/ui-product-states.ts` imports this and is read under Vitest by the source rules.
import type { Page } from "@playwright/test";

/**
 * The actions of an image of the product: the order is two buttons on the row, and Substituir and Remover are items
 * of the menu "Mais ações para a imagem N". The focus of a menu that closes goes back to its button.
 */
export const imageMenu = (page: Page, position: number) =>
  page.getByRole("button", { name: `Mais ações para a imagem ${position}` });

/** Opens the menu of the image and chooses the item, by pointer or by keyboard (Enter on the button, Enter on the item). */
export async function chooseImageAction(
  page: Page,
  position: number,
  action: "Remover" | "Substituir",
  how: "click" | "keyboard" = "click"
) {
  const item = page.getByRole("menuitem", {
    name: `${action} imagem ${position}`,
  });
  if (how === "keyboard") {
    await imageMenu(page, position).focus();
    await page.keyboard.press("Enter");
    await item.waitFor();
    await item.focus();
    await page.keyboard.press("Enter");
    return;
  }
  await imageMenu(page, position).click();
  await item.click();
}

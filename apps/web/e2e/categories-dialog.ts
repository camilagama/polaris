import type { Page } from "@playwright/test";
import { expect } from "@playwright/test";

export const newCategoryButton = (page: Page) =>
  page.getByRole("button", { exact: true, name: "Nova categoria" });

/** "Nova categoria" opens the dialog that creates one. */
export async function openNewCategory(page: Page) {
  await newCategoryButton(page).click();
  const dialog = page.getByRole("dialog", { name: "Nova categoria" });
  await expect(dialog).toBeVisible();
  return dialog;
}

/** "Renomear" in the menu of the row opens the same dialog with the name it has. */
export async function openRenameCategory(page: Page, name: string) {
  await page.getByRole("button", { name: `Mais ações para ${name}` }).click();
  await page.getByRole("menuitem", { exact: true, name: "Renomear" }).click();
  const dialog = page.getByRole("dialog", { name: "Renomear categoria" });
  await expect(dialog).toBeVisible();
  return dialog;
}

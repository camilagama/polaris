import type { Locator, Page } from "@playwright/test";

/** The query the row of Lançamentos asks: below 30 rem it keeps "Editar" inside its "…" menu, whatever the font size. */
const NARROW_ROW_QUERY = "not all and (min-width: 30rem)";

export const expenseRowIsNarrow = (page: Page): Promise<boolean> =>
  page.evaluate((query) => matchMedia(query).matches, NARROW_ROW_QUERY);

/** What opens the edit of a row and takes the focus back when the form closes: the "Editar" button, or the "…" menu where the button is not drawn. */
export async function expenseEditOrigin(
  page: Page,
  description: string
): Promise<Locator> {
  return page.getByRole("button", {
    name: (await expenseRowIsNarrow(page))
      ? `Mais ações para ${description}`
      : `Editar despesa ${description}`,
  });
}

/** Opens the edit form of a row: the button, or the menu and its "Editar" item. */
export async function openExpenseEdit(
  page: Page,
  description: string
): Promise<void> {
  await (await expenseEditOrigin(page, description)).click();
  if (await expenseRowIsNarrow(page)) {
    await page
      .getByRole("menuitem", { name: `Editar despesa ${description}` })
      .click();
  }
}

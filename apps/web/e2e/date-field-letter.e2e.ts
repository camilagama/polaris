/// <reference lib="dom" />
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { FakeReportServer } from "./dashboard/shared";
import {
  assertNoPageScroll,
  expectReflowFont,
  openReflowViewport,
  reflowTest,
  skipOutsideChromium,
} from "./reflow";
import { json, serve } from "./shell-server";
import { WORKER_MARK } from "./worker-mark";

/**
 * A date inside a form is a field value: with touch its letter is the 16 px of the text field beside it. At 320 px with
 * the browser font at 20 px the date and the period still fit on one line of their button, inside the field, and the
 * "Dia" of the sale does not run over the "Hora".
 */
const NOW = new Date("2026-10-14T12:00:00-03:00");
const SLACK = 0.5;
const GOAL_PERIOD = /^Período da meta,/;

skipOutsideChromium();

const openForm = async (page: Page) => {
  await page.clock.setFixedTime(NOW);
  await serve(page);
};

async function openNewExpense(page: Page) {
  await openForm(page);
  await page.route("**/rpc/expense/list", (route) =>
    route.fulfill(
      json({
        expenses: [],
        nextCursor: null,
        total: "0.00",
        totalsByCategory: [],
      })
    )
  );
  await page.route("**/rpc/expense/listCategories", (route) =>
    route.fulfill(json({ categories: [] }))
  );
  await page.goto("/expenses");
  await page.getByRole("button", { exact: true, name: "Nova despesa" }).click();
  const dialog = page.getByRole("dialog", { name: "Nova despesa" });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function openNewGoal(page: Page) {
  const server = new FakeReportServer();
  await openForm(page);
  // registered after `serve`, which cuts every other /rpc: the latest route wins
  await page.route("**/rpc/{report,goal}/**", async (route) => {
    const procedure = new URL(route.request().url()).pathname.replace(
      "/rpc/",
      ""
    );
    const body = route.request().postDataJSON() as {
      json?: Record<string, unknown>;
    };
    const answer = await server.handle(procedure, body.json ?? {});
    await route.fulfill({
      body: JSON.stringify(answer.body),
      contentType: "application/json",
      headers: { ...WORKER_MARK },
      status: answer.status,
    });
  });
  await page.goto("/dashboard?aba=metas&meta=nova");
  const dialog = page.getByRole("dialog", { name: "Nova meta" });
  await expect(dialog).toBeVisible();
  return dialog;
}

const fontSizeOf = (target: Locator) =>
  target.evaluate((element) => getComputedStyle(element).fontSize);

/**
 * The date button of a field: its text is on one line and inside the button, and the button is inside the field that
 * holds it, whose width is the room the form gives.
 */
async function expectDateFits(button: Locator) {
  const measures = await button.evaluate((element) => {
    const text = element.querySelector("span") as HTMLElement;
    const field = element.closest('[data-slot="field"]') as HTMLElement;
    const textBox = text.getBoundingClientRect();
    const buttonBox = element.getBoundingClientRect();
    return {
      buttonRight: buttonBox.right,
      fieldRight: field.getBoundingClientRect().right,
      lines: Math.round(
        textBox.height / Number.parseFloat(getComputedStyle(text).lineHeight)
      ),
      textRight: textBox.right,
    };
  });
  expect(measures.lines, "linhas do texto da data").toBe(1);
  expect(measures.textRight, "o texto cabe no botão").toBeLessThanOrEqual(
    measures.buttonRight + SLACK
  );
  expect(measures.buttonRight, "o botão cabe no campo").toBeLessThanOrEqual(
    measures.fieldRight + SLACK
  );
}

/** No sideways scroll of the page, nor of a box that scrolls inside the dialog. */
async function expectNoSidewaysScroll(page: Page, root: Locator) {
  await assertNoPageScroll(page);
  const overflowing = await root.evaluate((element) =>
    [element, ...element.querySelectorAll("*")]
      .filter((node) => {
        const { overflowX } = getComputedStyle(node);
        return (
          (overflowX === "auto" || overflowX === "scroll") &&
          node.scrollWidth > node.clientWidth + 1
        );
      })
      .map((node) => node.outerHTML.slice(0, 120))
  );
  expect(overflowing, "caixas com rolagem lateral").toEqual([]);
}

test.describe("a letra da data no toque", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { height: 740, width: 360 },
  });

  test("em Nova despesa, a data tem a letra do campo Valor", async ({
    page,
  }) => {
    const dialog = await openNewExpense(page);
    const date = dialog.getByRole("button", { name: "Data da despesa," });
    const amount = dialog.getByRole("textbox", { name: "Valor" });
    expect(await fontSizeOf(amount)).toBe("16px");
    await expect.poll(() => fontSizeOf(date)).toBe(await fontSizeOf(amount));
  });
});

test.describe("a 320 px com letra de 20 px", () => {
  reflowTest("a data da despesa cabe no campo", async ({ page }) => {
    await openReflowViewport(page);
    const dialog = await openNewExpense(page);
    await expectReflowFont(page);
    await expectDateFits(
      dialog.getByRole("button", { name: "Data da despesa," })
    );
    await expectNoSidewaysScroll(page, dialog);
  });

  reflowTest("o período da meta cabe no campo", async ({ page }) => {
    await openReflowViewport(page);
    const dialog = await openNewGoal(page);
    await expectReflowFont(page);
    const period = dialog.getByRole("button", { name: GOAL_PERIOD });
    await expect(period).toHaveAccessibleName("Período da meta, 01/10 a 31/10");
    await expectDateFits(period);
    await expectNoSidewaysScroll(page, dialog);
  });

  reflowTest("o Dia da venda cabe sem cobrir a Hora", async ({ page }) => {
    await openReflowViewport(page);
    await openForm(page);
    await page.goto("/sales");
    await expectReflowFont(page);
    await page.getByRole("button", { name: "Alterar data e ajustes" }).click();
    const day = page.getByRole("button", { name: "Dia," });
    await day.click();
    await page
      .getByRole("dialog", { name: "Dia" })
      .getByRole("button", { exact: true, name: "Hoje" })
      .click();
    await expect(day).toHaveAccessibleName("Dia, 14/10/2026");
    await expectDateFits(day);
    const time = page.getByRole("textbox", { name: "Hora" });
    const [dayBox, timeBox] = await Promise.all([
      day.boundingBox(),
      time.boundingBox(),
    ]);
    if (!(dayBox && timeBox)) {
      throw new Error("Dia e Hora precisam estar na tela");
    }
    const apart =
      dayBox.x + dayBox.width <= timeBox.x + SLACK ||
      dayBox.y + dayBox.height <= timeBox.y + SLACK;
    expect(apart, "Dia e Hora não se sobrepõem").toBe(true);
    await expectNoSidewaysScroll(page, page.locator("main"));
  });
});

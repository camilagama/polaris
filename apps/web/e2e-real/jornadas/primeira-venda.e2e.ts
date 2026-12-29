import type { Locator } from "@playwright/test";
import { localDate } from "../calendar";
import { expect, openJourney, testNow, test } from "../fixtures";
import { confirmSale, fillSale, type SaleLineInput } from "../pages/venda";
import { seedProduct, seedStock } from "../seed";

const ZONE = "America/Sao_Paulo";
const FIRST_STEPS_KEY = "polaris.home.firstSteps";
const FIRST_SALE_LINE =
  "1ª venda registrada. Veja o Hoje no Início e o resultado estimado em Resultado.";
const CANDLE = /Vela aromática/;
const EXPENSES_URL = /\/expenses$/;
const SALE_URL = /\/sales$/;
const EMPTY_PERIOD = /^Sem vendas nem despesas em /;

const LINE: SaleLineInput = {
  charged: "45,00",
  option: CANDLE,
  quantity: 1,
  search: "Vela",
};

const SALE_TERM = /^Venda$/;
const SALE_CODE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The code of the sale, which the card keeps behind "Mais detalhes" instead of among the dates. */
async function openedSaleCode(panel: Locator): Promise<string> {
  await expect(
    panel.getByRole("term").filter({ hasText: SALE_TERM })
  ).toHaveCount(0);
  await panel.getByRole("button", { name: "Mais detalhes" }).click();
  const code = panel.getByText(SALE_CODE);
  await expect(code).toBeVisible();
  return code.innerText();
}

/**
 * Journey of the first sale and the empty Resultado (corte primeira-venda-e-resultado-vazio, AC-1, AC-4, AC-5): the line
 * of the first sale is in the panel of the sale the server confirms while this tab knows the store never sold, with its
 * two links, and not in the next one; a period with nothing in it offers a new sale and a new expense.
 */
test("primeira venda: a linha com os dois links aparece na 1ª venda confirmada e não na 2ª", async ({
  browser,
}, testInfo) => {
  const journey = await openJourney(browser, testInfo, "primeira-venda", {
    organization: { timezone: ZONE },
  });
  const { page } = journey;
  const organizationId = journey.organizationId as string;
  const { rpc } = journey.user;
  const candle = await seedProduct(
    rpc,
    organizationId,
    "Vela aromática",
    "45.00"
  );
  await seedStock(
    rpc,
    organizationId,
    candle.variantId,
    5,
    "12.00",
    localDate(testNow(), ZONE)
  );

  // the Início reads the steps of a store that never sold and keeps them in this tab
  await page.goto("/");
  await expect
    .poll(async () =>
      page.evaluate((key) => {
        const kept = sessionStorage.getItem(key);
        return kept === null
          ? null
          : (JSON.parse(kept) as { done: number }).done;
      }, FIRST_STEPS_KEY)
    )
    .toBe(2);

  await page.goto("/sales");
  await fillSale(page, [LINE], []);
  const first = await confirmSale(page);
  await expect(first).toContainText(FIRST_SALE_LINE);
  const toHome = first.getByRole("link", { name: "Ver o Início" });
  const toResult = first.getByRole("link", { name: "Ver o Resultado" });
  await expect(toHome).toHaveAttribute("href", "/");
  await expect(toResult).toHaveAttribute("href", "/dashboard");
  await expect(toHome).not.toBeFocused();
  await expect(toResult).not.toBeFocused();
  const firstId = await openedSaleCode(first);
  // the form started over: the second sale, confirmed by the same server, has no line
  await fillSale(page, [LINE], []);
  const second = await confirmSale(page);
  expect(await openedSaleCode(second)).not.toBe(firstId);
  await expect(second).not.toContainText("1ª venda registrada");
  await expect(page.getByRole("link", { name: "Ver o Início" })).toHaveCount(0);

  // a page loaded again keeps no panel, so no line
  await page.goto("/sales");
  await expect(page.getByRole("link", { name: "Ver o Início" })).toHaveCount(0);
});

test("resultado vazio: Nova venda leva à Venda e Nova despesa à tela de Despesas", async ({
  browser,
}, testInfo) => {
  const journey = await openJourney(browser, testInfo, "resultado-vazio", {
    organization: { timezone: ZONE },
  });
  const { page } = journey;

  await page.goto("/dashboard");
  await expect(page.getByText(EMPTY_PERIOD)).toBeVisible();
  await page.getByRole("link", { exact: true, name: "Nova despesa" }).click();
  await expect(page).toHaveURL(EXPENSES_URL);
  // the open form takes the screen under it out of the accessibility tree
  await expect(
    page.getByRole("heading", {
      includeHidden: true,
      level: 1,
      name: "Despesas",
    })
  ).toBeVisible();
  await expect(
    page.getByRole("dialog", { name: "Nova despesa" })
  ).toBeVisible();

  await page.goto("/dashboard");
  await page.getByRole("link", { exact: true, name: "Nova venda" }).click();
  await expect(page).toHaveURL(SALE_URL);
  await expect(page.getByRole("form", { name: "Nova venda" })).toBeVisible();
});

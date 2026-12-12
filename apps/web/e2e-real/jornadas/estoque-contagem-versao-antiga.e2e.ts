import type { Page } from "@playwright/test";
import { localDate } from "../calendar";
import { expect, openJourney, testNow, type Sql, test } from "../fixtures";
import { nextCommandId, seedProduct, seedStock } from "../seed";

const COUNT_ONE_MORE = /Contagem registrada \(\+1 unidade\)\.\s*Saldo: 4/;
const ZONE = "America/Sao_Paulo";

const COUNT_BALANCE_MOVED =
  "O saldo mudou depois que você abriu a contagem. Atualizamos o saldo: revise a quantidade contada e confirme de novo.";
const COST_BALANCE_MOVED =
  "O saldo mudou depois que você abriu o painel. Atualizamos o saldo: revise e confirme o custo de novo.";
const COUNT_BALANCE_READ =
  "O saldo no sistema mudou para 3. Confira a quantidade contada e confirme de novo.";
const COST_BALANCE_READ =
  "O saldo no sistema mudou para 3. Confira o custo e confirme de novo.";

interface Stored {
  cost: string | null;
  counts: number;
  movements: number;
  quantity: number;
}

async function stored(sql: Sql, variantId: string): Promise<Stored> {
  const { rows } = await sql.query<Stored>(
    `SELECT (SELECT quantity FROM inventory_balances WHERE variant_id = $1) AS quantity,
            (SELECT moving_average_cost::text FROM inventory_balances WHERE variant_id = $1) AS cost,
            (SELECT count(*)::int FROM stock_movements WHERE variant_id = $1) AS movements,
            (SELECT count(*)::int FROM stock_movements
               WHERE variant_id = $1 AND movement_type = 'inventory_count') AS counts`,
    [variantId]
  );
  return rows[0] as Stored;
}

const alertWith = (page: Page, text: string) =>
  page.getByRole("alert").filter({ hasText: text });

declare global {
  interface Window {
    alertTexts?: string[];
  }
}

/** Keeps every text an alert shows: the refusal reads "mudou depois que você abriu" until the balance is read, then names the new balance. */
async function recordAlerts(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const seen: string[] = [];
    window.alertTexts = seen;
    new MutationObserver(() => {
      for (const node of document.querySelectorAll('[role="alert"]')) {
        const text = node.textContent?.trim();
        if (text && !seen.includes(text)) {
          seen.push(text);
        }
      }
    }).observe(document, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  });
}

const shownAlerts = (page: Page) =>
  page.evaluate(() => window.alertTexts ?? []);

/**
 * The balance moves under an open panel: the server refuses the count of 4 on the version the panel read (the dialog
 * opened on 5 units, a write-off of 2 by another device left 3), writes nothing, and the second confirmation, on the
 * balance the screen read again, is the one that counts.
 */
test("estoque: contagem aberta sobre saldo que mudou é recusada e só a segunda confirmação grava", async ({
  browser,
  sql,
}, testInfo) => {
  const journey = await openJourney(
    browser,
    testInfo,
    "estoque-contagem-antiga",
    {
      organization: { timezone: ZONE },
    }
  );
  const { page } = journey;
  const organizationId = journey.organizationId as string;
  const { rpc } = journey.user;
  const today = localDate(testNow(), ZONE);
  const product = await seedProduct(
    rpc,
    organizationId,
    "Pote de vidro",
    "20.00"
  );
  await seedStock(rpc, organizationId, product.variantId, 5, "12.50", today);
  expect(await stored(sql, product.variantId)).toEqual({
    cost: "12.500000",
    counts: 0,
    movements: 1,
    quantity: 5,
  });

  await recordAlerts(page);
  await page.goto("/inventory");
  await page
    .getByRole("button", {
      exact: true,
      name: `Contar estoque de ${product.productName}, Variante padrão`,
    })
    .click();
  await expect(page.getByLabel("Quantidade contada")).toBeVisible();

  await rpc.inventory.writeOffStock({
    commandId: nextCommandId(),
    commandVersion: 1,
    occurredOn: today,
    organizationId,
    quantity: 2,
    reasonCode: "damaged",
    variantId: product.variantId,
  });
  const afterWriteOff = await stored(sql, product.variantId);
  expect(afterWriteOff).toMatchObject({ movements: 2, quantity: 3 });

  await page.getByLabel("Quantidade contada").fill("4");
  await page.getByRole("button", { name: "Revisar" }).click();
  await page.getByRole("button", { name: "Confirmar contagem" }).click();
  await expect(alertWith(page, COUNT_BALANCE_READ)).toBeVisible();
  expect(await stored(sql, product.variantId)).toEqual(afterWriteOff);
  expect(await shownAlerts(page)).toContain(COUNT_BALANCE_MOVED);

  await page.getByRole("button", { name: "Revisar" }).click();
  await page.getByRole("button", { name: "Confirmar contagem" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: COUNT_ONE_MORE })
  ).toBeVisible();
  await expect
    .poll(() => stored(sql, product.variantId))
    .toEqual({ ...afterWriteOff, counts: 1, movements: 3, quantity: 4 });
});

/**
 * The same under the cost panel: the units on hand have no cost, the panel opens on 5, a write-off by another device
 * leaves 3, and the cost informed is refused with nothing written; the cost goes in on the second confirmation.
 */
test("estoque: custo informado sobre saldo que mudou é recusado e só o segundo envio grava", async ({
  browser,
  sql,
}, testInfo) => {
  const journey = await openJourney(browser, testInfo, "estoque-custo-antigo", {
    organization: { timezone: ZONE },
  });
  const { page } = journey;
  const organizationId = journey.organizationId as string;
  const { rpc } = journey.user;
  const today = localDate(testNow(), ZONE);
  const product = await seedProduct(
    rpc,
    organizationId,
    "Vela de soja",
    "30.00"
  );
  await rpc.inventory.inventoryCount({
    commandId: nextCommandId(),
    commandVersion: 1,
    expectedVersion: 0,
    occurredOn: today,
    organizationId,
    physicalQuantity: 5,
    variantId: product.variantId,
  });
  expect(await stored(sql, product.variantId)).toEqual({
    cost: null,
    counts: 1,
    movements: 1,
    quantity: 5,
  });

  await recordAlerts(page);
  await page.goto("/inventory");
  await page
    .getByRole("button", {
      exact: true,
      name: `Informar custo de ${product.productName}, Variante padrão`,
    })
    .click();
  await expect(
    page.getByText("Para as 5 unidades que você tem agora.")
  ).toBeVisible();

  await rpc.inventory.writeOffStock({
    commandId: nextCommandId(),
    commandVersion: 1,
    occurredOn: today,
    organizationId,
    quantity: 2,
    reasonCode: "damaged",
    variantId: product.variantId,
  });
  const afterWriteOff = await stored(sql, product.variantId);
  expect(afterWriteOff).toEqual({
    cost: null,
    counts: 1,
    movements: 2,
    quantity: 3,
  });

  await page.getByLabel("Custo de cada unidade", { exact: true }).fill("12,50");
  await page.getByRole("button", { name: "Revisar" }).click();
  await page.getByRole("button", { name: "Confirmar custo" }).click();
  await expect(alertWith(page, COST_BALANCE_READ)).toBeVisible();
  expect(await stored(sql, product.variantId)).toEqual(afterWriteOff);
  expect(await shownAlerts(page)).toContain(COST_BALANCE_MOVED);

  await page.getByRole("button", { name: "Revisar" }).click();
  await page.getByRole("button", { name: "Confirmar custo" }).click();
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "Custo informado." })
      .filter({ hasText: "custo médio: R$ 12,50" })
  ).toBeVisible();
  await expect
    .poll(() => stored(sql, product.variantId))
    .toEqual({
      ...afterWriteOff,
      cost: "12.500000",
      counts: 2,
      movements: 3,
    });
});

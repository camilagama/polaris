import type { Page } from "@playwright/test";
import { extremeTimeZone, localDate } from "../calendar";
import { expect, openJourney, test, testNow } from "../fixtures";
import { cents, numericCents } from "../oracle";
import { seedProduct, seedStock } from "../seed";

type Sql = Parameters<Parameters<typeof test>[2]>[0]["sql"];

const DIALOG = "Importar planilha";
const SHIRT = "Camiseta básica";
const MUG = "Caneca esmaltada";
const GHOST = "Fantasma";
const HEADER = "Nome;Quantidade;Custo de cada unidade";
const FILE_LINES = [
  HEADER,
  `${SHIRT};4;15,00`,
  `${MUG};6;9,50`,
  `${GHOST};1;1,00`,
] as const;
const RECEIPT_MODE = /^Dar entrada em produtos que já existem/;
const ALL_TAB = /^Todas/;
const SHIRT_STOCK = 10;
const MUG_STOCK = 5;

interface Snapshot {
  balance: number;
  listPrice: string | null;
  movements: { delta: number; on: string; unitCost: string }[];
  name: string;
}

async function snapshot(sql: Sql, organizationId: string): Promise<Snapshot[]> {
  const { rows } = await sql.query<{
    balance: number;
    list_price: string | null;
    movements: { delta: number; on: string; unitCost: string }[];
    name: string;
  }>(
    `SELECT p.name,
            (SELECT v.list_price::text FROM product_variants v WHERE v.product_id = p.id) AS list_price,
            (SELECT sum(b.quantity)::int FROM inventory_balances b WHERE b.product_id = p.id) AS balance,
            COALESCE((SELECT json_agg(json_build_object('delta', m.quantity_delta, 'on', m.occurred_on::text, 'unitCost', m.unit_cost::text) ORDER BY m.variant_sequence)
                        FROM stock_movements m WHERE m.product_id = p.id), '[]'::json) AS movements
       FROM products p WHERE p.organization_id = $1 ORDER BY p.name`,
    [organizationId]
  );
  return rows.map((row) => ({
    balance: row.balance,
    listPrice: row.list_price,
    movements: row.movements,
    name: row.name,
  }));
}

const dialogOf = (page: Page) => page.getByRole("dialog", { name: DIALOG });

async function openEntry(page: Page) {
  await page.goto("/products");
  await page.getByRole("button", { name: DIALOG }).click();
  await dialogOf(page).getByRole("radio", { name: RECEIPT_MODE }).click();
  await dialogOf(page)
    .locator('input[type="file"]')
    .setInputFiles({
      buffer: Buffer.from(`${FILE_LINES.join("\r\n")}\r\n`, "utf8"),
      mimeType: "text/csv",
      name: "reposicao.csv",
    });
  await expect(dialogOf(page).getByText("reposicao.csv")).toBeVisible();
  await dialogOf(page).getByRole("button", { name: "Ver a prévia" }).click();
  await expect(dialogOf(page).getByText("Passo 2 de 4 · Prévia")).toBeVisible();
}

/**
 * Entry of stock by spreadsheet against the database. The preview counts the rows and writes nothing; the
 * confirmation adds the quantity of the two known products as receipts of the stock ledger (dated today in the
 * organization's zone, with the cost of the file), refuses the unknown name without moving anything, and leaves the
 * name and the list price of the products as they were. The same file sent again on the same day is answered as already
 * entered: no movement is added and the balances stay.
 */
test("entrada de estoque por planilha: a prévia não grava, a confirmação soma uma vez e o mesmo arquivo no mesmo dia não soma de novo", async ({
  browser,
  sql,
}, testInfo) => {
  test.setTimeout(120_000);
  const zone = extremeTimeZone(testNow());
  const journey = await openJourney(browser, testInfo, "entrada-planilha", {
    organization: { timezone: zone },
  });
  const { page } = journey;
  const organizationId = journey.organizationId as string;
  const today = localDate(testNow(), zone);
  const stocked = [
    [SHIRT, SHIRT_STOCK, "12.00"],
    [MUG, MUG_STOCK, "8.00"],
  ] as const;
  await Promise.all(
    stocked.map(async ([name, stock, cost]) => {
      const product = await seedProduct(
        journey.user.rpc,
        organizationId,
        name,
        "49.90"
      );
      await seedStock(
        journey.user.rpc,
        organizationId,
        product.variantId,
        stock,
        cost,
        today
      );
    })
  );
  const before = await snapshot(sql, organizationId);

  await openEntry(page);
  const dialog = dialogOf(page);
  await expect(dialog.getByText("1 com erro (não entra)")).toBeVisible();
  await expect(dialog.getByText("2 vão entrar")).toBeVisible();
  await dialog.getByRole("tab", { name: ALL_TAB }).click();
  await expect(
    dialog.getByText(`Saldo agora ${SHIRT_STOCK}. Entram 4. Saldo depois 14.`)
  ).toBeVisible();
  await expect(
    dialog.getByText(`Saldo agora ${MUG_STOCK}. Entram 6. Saldo depois 11.`)
  ).toBeVisible();
  expect(await snapshot(sql, organizationId)).toEqual(before);

  await dialog
    .getByRole("button", { name: "Dar entrada em 2 produtos" })
    .click();
  await expect(dialog.getByText("Entrada em 2 produtos.")).toBeVisible({
    timeout: 60_000,
  });
  await expect(dialog.getByText("1 linha não entrou.")).toBeVisible();
  await expect(
    dialog.getByRole("row", { name: new RegExp(GHOST) })
  ).toContainText("Produto não encontrado");

  const after = await snapshot(sql, organizationId);
  const byName = (rows: Snapshot[], name: string) =>
    rows.find((row) => row.name === name);
  expect(after.map((row) => row.name)).toEqual([MUG, SHIRT]);
  expect(byName(after, SHIRT)?.balance).toBe(SHIRT_STOCK + 4);
  expect(byName(after, MUG)?.balance).toBe(MUG_STOCK + 6);
  const shirtReceipt = byName(after, SHIRT)?.movements.at(-1);
  expect(shirtReceipt?.delta).toBe(4);
  expect(shirtReceipt?.on).toBe(today);
  expect(numericCents(shirtReceipt?.unitCost ?? "")).toBe(cents("15,00"));
  for (const row of after) {
    expect(row.listPrice).toBe(byName(before, row.name)?.listPrice);
    expect(row.movements).toHaveLength(
      (byName(before, row.name)?.movements.length ?? 0) + 1
    );
  }

  // the same file again on the same day: answered as already entered, nothing is added
  await dialog
    .getByRole("button", { name: "Dar entrada com outro arquivo" })
    .click();
  await dialog.locator('input[type="file"]').setInputFiles({
    buffer: Buffer.from(`${FILE_LINES.join("\r\n")}\r\n`, "utf8"),
    mimeType: "text/csv",
    name: "reposicao.csv",
  });
  await dialog.getByRole("button", { name: "Ver a prévia" }).click();
  await expect(dialog.getByText("Passo 2 de 4 · Prévia")).toBeVisible();
  await dialog
    .getByRole("button", { name: "Dar entrada em 2 produtos" })
    .click();
  await expect(
    dialog.getByText(
      "Nenhuma entrada nova: este arquivo já tinha entrado hoje."
    )
  ).toBeVisible({ timeout: 60_000 });
  expect(await snapshot(sql, organizationId)).toEqual(after);
});

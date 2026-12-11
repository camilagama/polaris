/// <reference lib="dom" />

import type { BrowserContext, Page } from "@playwright/test";
import { localDate } from "../calendar";
import { expect, openJourney, testNow, test } from "../fixtures";
import { cents, numericCents, saleTotals } from "../oracle";
import { confirmSale, fillSale } from "../pages/venda";
import { nextCommandId, seedProduct, seedStock } from "../seed";

const REFUSED_SALE_TITLE = /^Venda de R\$ 70,00 · \d{2}\/\d{2},\s\d{2}:\d{2}$/;
const ZONE = "America/Sao_Paulo";
const CLOSED_PANEL = /\/loja-encerrada\?loja=/;
const REOPENED = /\/\?reaberta=1$/;
const ATTENTION_URL = /\/attention$/;
const DISCARD_SALE_DIALOG = /Confirmar descarte de Venda de R\$ 70,00/;
const MUG = /Caneca/;
const LIST_CLOSED = "/rpc/organization/listClosed";
const LIST_MINE = "/rpc/organization/listMine";
const BOOTSTRAP_PAGE = "/rpc/sync/bootstrapPage";
const DEVICE_KEY = "polaris.offline.device";
const SESSION_ENDED = /Sua sessão acabou|sessão expirou/;
const STOCK = 10;
const SOLD = 2;

type Sql = Parameters<Parameters<typeof test>[2]>[0]["sql"];

/**
 * Offline writes are a Pro capability and the stack has no provider: the billing record of an active subscription,
 * written into the run database, as `encerramento.e2e.ts` does.
 */
async function makePro(sql: Sql, organizationId: string): Promise<void> {
  await sql.query(
    `INSERT INTO organization_billing (organization_id, state, access_ends_at, cycle_months)
     VALUES ($1, 'active', now() + interval '365 days', 1)`,
    [organizationId]
  );
}

/** The browser's calls to the real server, by path: observed on the context, never answered by the test. */
function countCalls(context: BrowserContext) {
  const calls = new Map<string, number>();
  context.on("request", (request) => {
    const { pathname } = new URL(request.url());
    calls.set(pathname, (calls.get(pathname) ?? 0) + 1);
  });
  return (path: string) => calls.get(path) ?? 0;
}

/** Every command of every outbox of the device (IndexedDB stores named `commands`), oldest first. */
function outbox(page: Page) {
  return page.evaluate(async () => {
    const found: { commandId: string; status: string; type: string }[] = [];
    for (const { name } of await indexedDB.databases()) {
      if (!name) {
        continue;
      }
      // biome-ignore lint/performance/noAwaitInLoops: a handful of tiny databases
      const database = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(name);
        request.onerror = () => reject(request.error);
        request.onsuccess = () => resolve(request.result);
      });
      if (database.objectStoreNames.contains("commands")) {
        const rows = await new Promise<
          { commandId: string; seq: number; status: string; type: string }[]
        >((resolve, reject) => {
          const request = database
            .transaction("commands", "readonly")
            .objectStore("commands")
            .getAll();
          request.onerror = () => reject(request.error);
          request.onsuccess = () => resolve(request.result);
        });
        rows.sort((a, b) => a.seq - b.seq);
        found.push(
          ...rows.map(({ commandId, status, type }) => ({
            commandId,
            status,
            type,
          }))
        );
      }
      database.close();
    }
    return found;
  });
}

async function books(sql: Sql, organizationId: string, variantId: string) {
  const [row] = (
    await sql.query<{
      balance: number;
      movements: number;
      sales: number;
      total: string | null;
    }>(
      `SELECT (SELECT quantity FROM inventory_balances WHERE variant_id = $1) AS balance,
              (SELECT sum(quantity_delta)::int FROM stock_movements WHERE variant_id = $1) AS movements,
              (SELECT count(*)::int FROM sales WHERE organization_id = $2) AS sales,
              (SELECT sum(i.quantity * i.charged_unit_price)
                 FROM sale_items i JOIN sales s ON s.id = i.sale_id
                WHERE s.organization_id = $2)::text AS total`,
      [variantId, organizationId]
    )
  ).rows;
  return row;
}

const syncChip = (page: Page) =>
  page.locator('[data-slot="badge"][role="status"]');

const deviceId = (page: Page) =>
  page.evaluate((key) => localStorage.getItem(key), DEVICE_KEY);

/**
 * The device side of the closure: a sale kept on the device without internet survives the closure
 * made elsewhere, the device says the store is closed and leads to its panel, and once the closure is undone the
 * kept sale is refused for good (the grant it carries was revoked by the closure), stays readable in Pendências and
 * "Refazer esta venda" records it again exactly once, the refused one being discarded only after the new one exists. Offline is the browser context's own (`setOffline`): the preview, the
 * service worker, the outbox and the server are the real ones.
 */
test("encerramento no aparelho: a venda guardada sem internet sobrevive ao encerramento, o aviso leva ao painel e, desfeito, ela fica recusada em Pendências e refazê-la entra uma vez, com o descarte só depois", async ({
  browser,
  sql,
}, testInfo) => {
  test.setTimeout(90_000);
  const journey = await openJourney(
    browser,
    testInfo,
    "encerramento-aparelho",
    {
      organization: { timezone: ZONE },
    }
  );
  const { page } = journey;
  const { rpc } = journey.user;
  const organizationId = journey.organizationId as string;
  const storeName = journey.name;
  const product = await seedProduct(rpc, organizationId, "Caneca", "35.00");
  await seedStock(
    rpc,
    organizationId,
    product.variantId,
    STOCK,
    "12.00",
    localDate(testNow(), ZONE)
  );
  await makePro(sql, organizationId);
  const calls = countCalls(page.context());

  // AC-4, the active side: an account whose store is active never asks for the closed ones
  await page.goto("/sales");
  await expect(
    page.getByRole("heading", { exact: true, name: "Nova venda" })
  ).toBeVisible();
  await expect(
    syncChip(page).filter({ hasText: "Tudo sincronizado" })
  ).toBeVisible({ timeout: 30_000 });
  expect(calls(LIST_MINE), "the counter sees the app's reads").toBeGreaterThan(
    0
  );
  expect(calls(LIST_CLOSED)).toBe(0);

  // one sale kept on the device, without internet
  await page.context().setOffline(true);
  await expect(syncChip(page).filter({ hasText: "Sem conexão" })).toBeVisible({
    timeout: 15_000,
  });
  await fillSale(
    page,
    [{ charged: "35,00", option: MUG, quantity: SOLD, search: "Caneca" }],
    []
  );
  await page
    .getByRole("button", { name: "Guardar venda neste aparelho" })
    .click();
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "Venda guardada neste aparelho" })
  ).toBeVisible();
  await expect(
    syncChip(page).filter({ hasText: "Sem conexão · 1 alteração guardada" })
  ).toBeVisible();
  const kept = await outbox(page);
  expect(kept).toEqual([
    { commandId: expect.any(String), status: "pending", type: "sale.confirm" },
  ]);
  const before = await books(sql, organizationId, product.variantId);
  expect(before).toMatchObject({ balance: STOCK, sales: 0 });

  // the owner closes the store elsewhere; then the internet comes back
  await rpc.organization.requestClosure({
    confirmation: storeName,
    organizationId,
  });
  await page.context().setOffline(false);

  // AC-2: the notice of the closed store, with the way to its panel, and not the one of an ended session
  const notice = page
    .getByRole("alert")
    .filter({ hasText: "Esta loja foi encerrada" });
  await expect(notice).toBeVisible({ timeout: 30_000 });
  await expect(notice).toContainText(
    "o que não foi enviado continua guardado na fila"
  );
  const panelLink = notice.getByRole("link", { name: "Ver a loja encerrada" });
  await expect(panelLink).toHaveAttribute(
    "href",
    `/loja-encerrada?loja=${organizationId}`
  );
  await expect(page.getByText(SESSION_ENDED)).toHaveCount(0);

  // AC-1: the queue still holds the same one command, and the server has no sale
  expect(await outbox(page)).toEqual(kept);
  expect(await books(sql, organizationId, product.variantId)).toEqual(before);

  await panelLink.click();
  await page.waitForURL(CLOSED_PANEL);
  await expect(
    page.getByRole("heading", {
      exact: true,
      level: 1,
      name: `${storeName} está encerrada`,
    })
  ).toBeVisible();
  await expect(page.getByText(SESSION_ENDED)).toHaveCount(0);
  expect(await outbox(page), "the panel keeps the queue").toEqual(kept);

  // AC-4: before touching "Desfazer", the panel says the kept sale is not sent by itself
  await expect(
    page.getByText(
      "1 alteração deste aparelho ainda não foi confirmada pelo Polaris. Se você desfizer o encerramento, ela não será enviada sozinha: fica em Pendências e precisa ser refeita."
    )
  ).toBeVisible({ timeout: 30_000 });
  const device = await deviceId(page);
  expect(device, "the device is registered").not.toBeNull();
  const pagesBeforeUndo = calls(BOOTSTRAP_PAGE);
  await page
    .getByRole("button", { exact: true, name: "Desfazer encerramento" })
    .click();
  const undo = page.getByRole("dialog", { name: "Desfazer o encerramento?" });
  await expect(undo).toContainText(
    "não foi enviado fica em Pendências e precisa ser refeito"
  );
  await undo.getByRole("button", { name: "Desfazer encerramento" }).click();
  await page.waitForURL(REOPENED);

  // AC-3: the grant the sale carries was revoked by the closure and does not come back: the server refuses it for good
  await expect
    .poll(() => outbox(page), { timeout: 30_000 })
    .toEqual([{ ...kept[0], status: "rejected" }]);
  const refused = await sql.query<{ code: string; status: string }>(
    "SELECT outcome_code AS code, outcome_status AS status FROM sync_commands WHERE organization_id = $1 AND command_id = $2",
    [organizationId, kept[0]?.commandId]
  );
  expect(refused.rows, "one refusal, recorded once").toEqual([
    { code: "authorization_revoked", status: "rejected" },
  ]);

  // the refusal is of the lease the sale was made under; the one the server issued after the undo is the device's, so
  // the device stays and the copy is read again from the server instead of being dropped for good
  await expect
    .poll(() => calls(BOOTSTRAP_PAGE), { timeout: 30_000 })
    .toBeGreaterThan(pagesBeforeUndo);
  expect(await deviceId(page), "the device is not forgotten").toBe(device);
  await expect(page.getByText(SESSION_ENDED)).toHaveCount(0);
  expect(await books(sql, organizationId, product.variantId)).toEqual(before);

  // the sale stays visible in Pendências, with its value and date, and without promising the access back
  await page.goto("/attention");
  const refusedSale = page.getByRole("listitem").filter({
    has: page.getByRole("heading", {
      name: REFUSED_SALE_TITLE,
    }),
  });
  await expect(refusedSale).toBeVisible({ timeout: 30_000 });
  await expect(refusedSale).toContainText("R$ 70,00");
  await expect(refusedSale).toContainText("O Polaris recusou esta venda");
  await expect(refusedSale).toContainText("Ela não é enviada sozinha");
  await expect(refusedSale).toContainText(
    "toque em Refazer esta venda e, depois de confirmar a nova, descarte esta"
  );
  await expect(refusedSale).not.toContainText("registre a venda de novo");
  await expect(refusedSale).not.toContainText("não o recebeu");
  await expect(refusedSale).not.toContainText("se o acesso não voltar");
  await expect(
    page.getByText("1 registro recusado", { exact: false })
  ).toBeVisible();

  // AC-3: with the stock short (units taken away elsewhere), the card says what is missing and Vender is not filled
  await rpc.inventory.writeOffStock({
    commandId: nextCommandId(),
    commandVersion: 1,
    occurredOn: localDate(testNow(), ZONE),
    organizationId,
    quantity: STOCK - 1,
    reasonCode: "damaged",
    variantId: product.variantId,
  });
  await refusedSale.getByRole("button", { name: "Refazer esta venda" }).click();
  const missing = refusedSale.getByRole("alert");
  await expect(missing).toContainText("A venda não foi preenchida em Vender");
  await expect(missing).toContainText(
    `Caneca: a venda tinha ${SOLD} unidades e o saldo é 1.`
  );
  await expect(page).toHaveURL(ATTENTION_URL);
  expect(
    await page.evaluate(() =>
      Object.keys(sessionStorage).filter((name) =>
        name.startsWith("polaris.sale.draft")
      )
    ),
    "no draft was written"
  ).toEqual([]);
  expect(await outbox(page), "the refused sale is still there").toEqual([
    { ...kept[0], status: "rejected" },
  ]);
  await seedStock(
    rpc,
    organizationId,
    product.variantId,
    STOCK - 1,
    "12.00",
    localDate(testNow(), ZONE)
  );

  // AC-2: "Refazer esta venda" opens Vender with the sale filled, and nothing is removed or sent by opening it
  await refusedSale.getByRole("button", { name: "Refazer esta venda" }).click();
  await page.waitForURL("**/sales");
  await expect(
    page.getByRole("heading", { exact: true, name: "Nova venda" })
  ).toBeVisible();
  await expect(
    page.getByText("Você está refazendo uma venda recusada")
  ).toBeVisible();
  const line = page.getByRole("group", { exact: true, name: "Item 1" });
  await expect(line.getByLabel("Quantidade")).toHaveValue(String(SOLD));
  await expect(line.getByLabel("Preço cobrado")).toHaveValue("35,00");
  await expect(line).toContainText("Caneca");
  await expect(
    page
      .getByRole("radiogroup", { name: "Método de pagamento" })
      .getByRole("radio", { name: "Dinheiro" })
  ).toBeChecked();
  expect(await outbox(page), "opening Vender removes nothing").toEqual([
    { ...kept[0], status: "rejected" },
  ]);
  expect((await books(sql, organizationId, product.variantId))?.sales).toBe(0);

  // AC-1: confirming records ONE new sale (a double tap included); the refused command is not sent again
  await confirmSale(page);
  const expected = saleTotals(
    [{ chargedCents: cents("35.00"), quantity: SOLD }],
    []
  );
  const after = await books(sql, organizationId, product.variantId);
  expect(after).toMatchObject({
    balance: STOCK - SOLD,
    movements: STOCK - SOLD,
    sales: 1,
  });
  expect(numericCents(after?.total as string)).toBe(expected.total);
  const commands = await sql.query<{ code: string | null; status: string }>(
    "SELECT outcome_code AS code, outcome_status AS status FROM sync_commands WHERE organization_id = $1",
    [organizationId]
  );
  expect(
    commands.rows,
    "the refused command stays refused, and only it"
  ).toEqual([{ code: "authorization_revoked", status: "rejected" }]);
  expect(await outbox(page), "nothing was removed before the new sale").toEqual(
    [{ ...kept[0], status: "rejected" }]
  );
  await expect(
    page.getByText("Venda refeita. A venda recusada continua em Pendências")
  ).toBeVisible();

  // only now the card offers to discard the refused sale, and there is no second redo
  await page.goto("/attention");
  const redone = page.getByRole("listitem").filter({
    has: page.getByRole("heading", { name: REFUSED_SALE_TITLE }),
  });
  await expect(redone).toContainText("Você já refez esta venda", {
    timeout: 30_000,
  });
  await expect(
    redone.getByRole("button", { name: "Refazer esta venda" })
  ).toHaveCount(0);
  await redone
    .getByRole("button", { name: "Descartar a venda recusada…" })
    .click();
  await expect(
    page.getByRole("group", { name: DISCARD_SALE_DIALOG })
  ).toContainText("A venda refeita já está registrada ou guardada e não muda");
  await page.getByRole("button", { name: "Confirmar descarte" }).click();
  await expect.poll(() => outbox(page), { timeout: 15_000 }).toEqual([]);
  await expect(
    syncChip(page).filter({ hasText: "Tudo sincronizado" })
  ).toBeVisible({ timeout: 30_000 });

  // the refused sale never became a sale: one sale, one movement, the stock taken once
  expect(await books(sql, organizationId, product.variantId)).toEqual(after);
  expect((await books(sql, organizationId, product.variantId))?.sales).toBe(1);
});

/** AC-4 (AC-10 of the closure): an account whose only store is closed opens on the panel of that store. */
test("encerramento no aparelho: conta só com loja encerrada abre no painel dela", async ({
  browser,
}, testInfo) => {
  const journey = await openJourney(
    browser,
    testInfo,
    "encerramento-so-encerrada",
    { organization: { timezone: ZONE } }
  );
  const { page } = journey;
  const organizationId = journey.organizationId as string;
  await journey.user.rpc.organization.requestClosure({
    confirmation: journey.name,
    organizationId,
  });
  const calls = countCalls(page.context());

  await page.goto("/");
  await page.waitForURL(`**/loja-encerrada?loja=${organizationId}`);
  await expect(
    page.getByRole("heading", {
      exact: true,
      level: 1,
      name: `${journey.name} está encerrada`,
    })
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { level: 1, name: "Abra a sua loja" })
  ).toHaveCount(0);
  expect(calls(LIST_CLOSED)).toBeGreaterThan(0);
});

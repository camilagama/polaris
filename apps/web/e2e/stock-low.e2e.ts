/// <reference lib="dom" />
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { serveHealth, WORKER_MARK } from "./worker-mark";

/**
 * The warning of low stock on Estoque in the real route, with the API answered by the test: the Baixo seal and the
 * Baixo filter exist only with the warning on, `/inventory?filtro=saldo-baixo` opens the list already filtered (and is
 * the plain screen with the warning off), and a limit saved in Configurações is the one Estoque shows when the
 * person goes there, with no reload of the page.
 */
const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const NOW = new Date("2026-10-30T15:00:00.000Z");
const FIELD = "Avisar quando restarem até";
const BALANCE_FIELD = /^Saldo/;

const rpc = (json: unknown, status = 200) => ({
  body: JSON.stringify({ json, meta: [] }),
  contentType: "application/json",
  headers: { ...WORKER_MARK },
  status,
});

const entry = (n: number, name: string, quantity: number) => ({
  isDefaultVariant: true,
  listPrice: "50.00",
  movingAverageCost: "10.000000",
  productId: `0199c2d0-0000-7000-8000-0000000000f${n}`,
  productName: name,
  productStatus: "active",
  quantity,
  sku: null,
  updatedAt: NOW.toISOString(),
  values: [],
  variantId: `0199c2d0-0000-7000-8000-0000000000b${n}`,
  version: 1,
});

const ENTRIES = [
  entry(1, "Camiseta lisa", 1),
  entry(2, "Calça jeans", 3),
  entry(3, "Boné aba reta", 4),
  entry(4, "Meia esportiva", 0),
];

interface Server {
  /** The limit the server holds; a save changes it. */
  limit: number | null;
  /** The bodies of the reads of the list (a page of 50), in order. */
  listReads: string[];
}

async function serve(page: Page, initialLimit: number | null): Promise<Server> {
  const server: Server = { limit: initialLimit, listReads: [] };
  await page.clock.setFixedTime(NOW);
  await page.route("**/api/auth/get-session", (route) =>
    route.fulfill({
      body: JSON.stringify({ session: { id: "s" }, user: { id: "u" } }),
      contentType: "application/json",
      headers: { ...WORKER_MARK },
    })
  );
  await serveHealth(page);
  await page.route("**/rpc/**", (route) => {
    const procedure = new URL(route.request().url()).pathname.replace(
      "/rpc/",
      ""
    );
    if (procedure === "organization/listMine") {
      return route.fulfill(
        rpc({ billingSelfService: true, organizations: [ORGANIZATION] })
      );
    }
    if (procedure === "stockSettings/get") {
      return route.fulfill(rpc({ lowStockThreshold: server.limit }));
    }
    if (procedure === "stockSettings/save") {
      const { json } = route.request().postDataJSON() as {
        json: { lowStockThreshold: number | null };
      };
      server.limit = json.lowStockThreshold;
      return route.fulfill(rpc({ changed: true, ...json }));
    }
    if (procedure === "inventory/listBalances") {
      const body = route.request().postData() ?? "";
      if (body.includes('"limit":100')) {
        return route.fulfill(rpc({ entries: [], nextCursor: null }));
      }
      server.listReads.push(body);
      const low = body.includes('"stock":"low"');
      const { limit } = server;
      return route.fulfill(
        rpc({
          entries: low
            ? ENTRIES.filter(
                (item) =>
                  limit !== null && item.quantity > 0 && item.quantity <= limit
              )
            : ENTRIES,
          nextCursor: null,
        })
      );
    }
    return route.abort("internetdisconnected");
  });
  return server;
}

const row = (page: Page, name: string) =>
  page.getByRole("listitem").filter({ hasText: name });

/** The sidebar on the desktop, the bar of destinations on the phone: Estoque is in both, and only one is shown. */
const estoqueLink = (page: Page) =>
  page
    .getByRole("navigation")
    .getByRole("link", { exact: true, name: "Estoque" })
    .locator("visible=true");

async function openBalanceChoices(page: Page) {
  await page
    .getByRole("search", { exact: true, name: "Filtrar estoque" })
    .getByRole("button", { exact: true, name: "Filtrar" })
    .click();
  await page
    .getByRole("menu", { name: "Filtrar por" })
    .getByRole("menuitem", { name: BALANCE_FIELD })
    .click();
  return page.getByRole("dialog", { name: "Saldo" });
}

test("com o aviso em 3 só o saldo de 1 a 3 mostra Baixo, e o zero mostra só Sem saldo", async ({
  page,
}) => {
  await serve(page, 3);
  await page.goto("/inventory");
  await expect(row(page, "Camiseta lisa")).toBeVisible();
  await expect(row(page, "Camiseta lisa").getByText("Baixo")).toBeVisible();
  await expect(row(page, "Calça jeans").getByText("Baixo")).toBeVisible();
  await expect(row(page, "Boné aba reta").getByText("Baixo")).toHaveCount(0);
  await expect(
    row(page, "Meia esportiva").getByText("Sem saldo")
  ).toBeVisible();
  await expect(row(page, "Meia esportiva").getByText("Baixo")).toHaveCount(0);
});

test("com o aviso desligado a tela é a de hoje: nenhum selo e o filtro sem Baixo", async ({
  page,
}) => {
  await serve(page, null);
  await page.goto("/inventory");
  await expect(row(page, "Camiseta lisa")).toBeVisible();
  await expect(page.getByText("Baixo", { exact: true })).toHaveCount(0);
  const choices = await openBalanceChoices(page);
  await expect(
    choices.getByRole("button", { exact: true, name: "Com saldo" })
  ).toBeVisible();
  await expect(
    choices.getByRole("button", { exact: true, name: "Sem saldo" })
  ).toBeVisible();
  await expect(
    choices.getByRole("button", { exact: true, name: "Baixo" })
  ).toHaveCount(0);
});

test("escolher Baixo lê do servidor só as variantes baixas, e o texto da lista conta as delas", async ({
  page,
}) => {
  const server = await serve(page, 3);
  await page.goto("/inventory");
  await expect(page.getByText("4 variantes")).toBeVisible();
  const choices = await openBalanceChoices(page);
  await choices.getByRole("button", { exact: true, name: "Baixo" }).click();
  const apply = choices.getByRole("button", { exact: true, name: "Aplicar" });
  if ((await apply.count()) > 0) {
    await apply.click();
  }
  await expect(page.getByText("2 variantes")).toBeVisible();
  await expect(row(page, "Boné aba reta")).toHaveCount(0);
  expect(server.listReads.at(-1)).toContain('"stock":"low"');
});

test("/inventory?filtro=saldo-baixo abre a lista já filtrada com o aviso ligado", async ({
  page,
}) => {
  const server = await serve(page, 3);
  await page.goto("/inventory?filtro=saldo-baixo");
  await expect(page.getByText("2 variantes")).toBeVisible();
  await expect(row(page, "Calça jeans")).toBeVisible();
  await expect(row(page, "Boné aba reta")).toHaveCount(0);
  expect(server.listReads.some((body) => body.includes('"stock":"low"'))).toBe(
    true
  );
});

test("/inventory?filtro=saldo-baixo com o aviso desligado é a tela sem filtro", async ({
  page,
}) => {
  const server = await serve(page, null);
  await page.goto("/inventory?filtro=saldo-baixo");
  await expect(page.getByText("4 variantes")).toBeVisible();
  expect(
    server.listReads.every((body) => !body.includes('"stock":"low"'))
  ).toBe(true);
  await expect(page.getByText("saldo-baixo")).toHaveCount(0);
});

test("o limite salvo em Configurações é o que o Estoque mostra ao voltar, sem recarregar a mão", async ({
  page,
}) => {
  await serve(page, null);
  await page.goto("/configuracoes?aba=estoque");
  await expect(page.getByLabel(FIELD)).toHaveValue("");
  await page.getByLabel(FIELD).fill("3");
  await page.getByRole("button", { name: "Salvar alterações" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Aviso ligado" })
  ).toBeVisible();

  await estoqueLink(page).click();
  await expect(row(page, "Camiseta lisa")).toBeVisible();
  await expect(row(page, "Camiseta lisa").getByText("Baixo")).toBeVisible();
});

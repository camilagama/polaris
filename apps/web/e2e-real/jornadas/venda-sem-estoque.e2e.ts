import type { Locator } from "@playwright/test";
import { localDate } from "../calendar";
import { expect, openJourney, testNow, test } from "../fixtures";
import { movements, queuedCommands } from "../pages/fila-e-estoque";
import { fillSale } from "../pages/venda";
import { seedProduct, seedStock } from "../seed";

const MUG = /Caneca esmaltada/;
const PANEL_PRODUCT_LINE = /^Caneca esmaltada\. Saldo atual: /;
const ENTRY_LINK = /^Dar entrada no estoque/;
const CONFIRMED = /Venda registrada|já estava confirmada/;
const REFUSAL = "A venda não foi registrada";
const UNKNOWN_VARIANT = "0199c2d0-0000-7000-8000-00000000dead";
const ZONE = "America/Sao_Paulo";

/**
 * `taps` counts what a person taps on the screen from the refusal to the finished sale: each control, and each field
 * that does not already have the focus.
 */
test("venda sem estoque: a recusa leva à entrada, a venda em andamento volta e conclui, uma venda só", async ({
  browser,
  sql,
}, testInfo) => {
  const journey = await openJourney(browser, testInfo, "venda-sem-estoque", {
    organization: { timezone: ZONE },
  });
  const { page } = journey;
  const organizationId = journey.organizationId as string;
  const product = await seedProduct(
    journey.user.rpc,
    organizationId,
    "Caneca esmaltada",
    "35.00"
  );
  const confirms: { commandId: string; occurredAt: string }[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/rpc/sale/confirm")) {
      const { json } = JSON.parse(request.postData() ?? "{}") as {
        json: { commandId: string; occurredAt: string };
      };
      confirms.push({
        commandId: json.commandId,
        occurredAt: json.occurredAt,
      });
    }
  });
  const count = async (table: "sales" | "stock_movements") =>
    Number(
      (
        await sql.query<{ n: string }>(
          table === "sales"
            ? "SELECT count(*)::text AS n FROM sales WHERE organization_id = $1"
            : "SELECT count(*)::text AS n FROM stock_movements WHERE variant_id = $1",
          [table === "sales" ? organizationId : product.variantId]
        )
      ).rows[0]?.n
    );

  await page.goto("/sales");
  await fillSale(
    page,
    [{ charged: "35,00", option: MUG, quantity: 2, search: "Caneca" }],
    []
  );
  const item = page.getByRole("group", { exact: true, name: "Item 1" });
  await expect(item).toContainText(
    "Sem estoque: saldo 0. Para vender, dê entrada no estoque."
  );
  const itemLink = item.getByRole("link", { name: ENTRY_LINK });
  await expect(itemLink).toHaveText(
    "Dar entrada no estoque de Caneca esmaltada"
  );
  await expect(itemLink).toHaveAttribute(
    "href",
    `/inventory?entrada=${product.variantId}&de=venda&quantidade=2`
  );
  expect(await itemLink.getAttribute("target")).toBeNull();

  await page.getByRole("button", { name: "Confirmar venda" }).click();
  const refusal = page.getByRole("alert").filter({ hasText: REFUSAL });
  await expect(refusal).toContainText(
    "A venda não foi registrada: falta estoque de Caneca esmaltada (pediu 2, saldo 0)."
  );
  await expect(page.locator(":focus").getByRole("alert")).toHaveCount(1);
  expect(await count("sales")).toBe(0);
  expect(await count("stock_movements")).toBe(0);
  expect(confirms).toHaveLength(1);

  let taps = 0;
  const tap = async (target: Locator) => {
    taps += 1;
    await target.click();
  };
  // a field that already has the focus (the panel opens on the quantity) is typed into with no tap
  const fill = async (target: Locator, value: string) => {
    const focused = await target.evaluate(
      (element) => element === document.activeElement
    );
    taps += focused ? 0 : 1;
    await target.fill(value);
  };

  const refusalLink = refusal.getByRole("link", { name: ENTRY_LINK });
  await expect(refusalLink).toHaveAttribute(
    "href",
    `/inventory?entrada=${product.variantId}&de=venda&quantidade=2`
  );
  await tap(refusalLink);
  await expect(
    page.getByRole("heading", { exact: true, level: 1, name: "Estoque" })
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Receber estoque" })
  ).toBeVisible();
  await expect(
    page
      .getByRole("region", { name: "Receber estoque" })
      .getByText(PANEL_PRODUCT_LINE)
  ).toBeVisible();
  expect(new URL(page.url()).search).toBe("");
  await expect(page.getByLabel("Quantidade recebida")).toHaveValue("2");
  await fill(page.getByLabel("Quantidade recebida"), "5");
  await fill(
    page.getByLabel("Custo de cada unidade", { exact: true }),
    "12,50"
  );
  await tap(page.getByRole("button", { exact: true, name: "Revisar" }));
  await tap(page.getByRole("button", { name: "Confirmar recebimento" }));
  await expect.poll(() => count("stock_movements")).toBe(1);

  await tap(
    page
      .getByRole("navigation", { exact: true, name: "Principal" })
      .getByRole("link", { exact: true, name: "Vender" })
  );
  const back = page.getByRole("group", { exact: true, name: "Item 1" });
  await expect(back).toContainText("Caneca esmaltada");
  await expect(back.getByLabel("Quantidade")).toHaveValue("2");
  await expect(back.getByLabel("Preço cobrado")).toHaveValue("35,00");
  await expect(back).toContainText("Saldo 5");
  await tap(page.getByRole("button", { name: "Confirmar venda" }));
  await expect(page.getByRole("region", { name: CONFIRMED })).toBeVisible();

  console.log(`toques desde a recusa até a venda concluída: ${taps}`);
  testInfo.annotations.push({ description: String(taps), type: "toques" });

  // one sale, and the one after the entry is a new attempt: its command and its instant are not the refused one's
  expect(await count("sales")).toBe(1);
  expect(confirms).toHaveLength(2);
  const [refused, accepted] = confirms;
  expect(accepted?.commandId).not.toBe(refused?.commandId);
  expect(Date.parse(accepted?.occurredAt ?? "")).toBeGreaterThan(
    Date.parse(refused?.occurredAt ?? "")
  );
  const [balance] = (
    await sql.query<{ quantity: number }>(
      "SELECT quantity FROM inventory_balances WHERE variant_id = $1",
      [product.variantId]
    )
  ).rows;
  expect(balance?.quantity).toBe(3);
  expect(await count("stock_movements")).toBe(2);
});

test("estoque pelo link: variante que não existe mostra um aviso curto, sem erro, e o parâmetro sai do endereço", async ({
  browser,
}, testInfo) => {
  const journey = await openJourney(browser, testInfo, "estoque-pelo-link", {
    organization: { timezone: ZONE },
  });
  const { page } = journey;
  await page.goto(`/inventory?entrada=${UNKNOWN_VARIANT}&de=venda`);
  await expect(
    page.getByRole("heading", { exact: true, level: 1, name: "Estoque" })
  ).toBeVisible();
  await expect(
    page.getByText(
      "Não achamos essa variante no estoque. Procure o produto na lista e use Receber."
    )
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Receber estoque" })
  ).toHaveCount(0);
  expect(new URL(page.url()).search).toBe("");
});

const WRITE_CALLS = ["/rpc/inventory/receiveStock", "/rpc/sync/push"];

/**
 * The seller asks for 3 of a variant with a balance of 1: the link on the line opens the receive panel with the 2 that
 * are missing, and opening it writes and queues nothing; the sale in progress is as it was on coming back.
 */
test("venda com saldo curto: o link da linha abre a entrada com a quantidade que falta e nada é gravado nem enfileirado", async ({
  browser,
  sql,
}, testInfo) => {
  const journey = await openJourney(browser, testInfo, "venda-saldo-curto", {
    organization: { timezone: ZONE },
  });
  const { page } = journey;
  const organizationId = journey.organizationId as string;
  const product = await seedProduct(
    journey.user.rpc,
    organizationId,
    "Caneca esmaltada",
    "35.00"
  );
  await seedStock(
    journey.user.rpc,
    organizationId,
    product.variantId,
    1,
    "12.00",
    localDate(testNow(), ZONE)
  );
  const writes: string[] = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (WRITE_CALLS.includes(pathname)) {
      writes.push(pathname);
    }
  });

  await page.goto("/sales");
  await fillSale(
    page,
    [{ charged: "35,00", option: MUG, quantity: 3, search: "Caneca" }],
    []
  );
  const item = page.getByRole("group", { exact: true, name: "Item 1" });
  await expect(item).toContainText("Acima do saldo (1)");
  const itemLink = item.getByRole("link", { name: ENTRY_LINK });
  await expect(itemLink).toHaveAttribute(
    "href",
    `/inventory?entrada=${product.variantId}&de=venda&quantidade=2`
  );
  await itemLink.click();

  await expect(
    page.getByRole("heading", { name: "Receber estoque" })
  ).toBeVisible();
  await expect(page.getByLabel("Quantidade recebida")).toHaveValue("2");
  expect(new URL(page.url()).search).toBe("");
  expect(writes).toEqual([]);
  expect(await movements(sql, product.variantId)).toBe(1);
  expect(await queuedCommands(page)).toBe(0);

  await page
    .getByRole("navigation", { exact: true, name: "Principal" })
    .getByRole("link", { exact: true, name: "Vender" })
    .click();
  const back = page.getByRole("group", { exact: true, name: "Item 1" });
  await expect(back).toContainText("Caneca esmaltada");
  await expect(back.getByLabel("Quantidade")).toHaveValue("3");
  expect(writes).toEqual([]);
  expect(await movements(sql, product.variantId)).toBe(1);
});

test("venda com duas linhas da mesma variante: os dois links abrem a entrada com o que falta no total", async ({
  browser,
  sql,
}, testInfo) => {
  const journey = await openJourney(
    browser,
    testInfo,
    "venda-linhas-da-variante",
    { organization: { timezone: ZONE } }
  );
  const { page } = journey;
  const organizationId = journey.organizationId as string;
  const product = await seedProduct(
    journey.user.rpc,
    organizationId,
    "Caneca esmaltada",
    "35.00"
  );
  await seedStock(
    journey.user.rpc,
    organizationId,
    product.variantId,
    4,
    "12.00",
    localDate(testNow(), ZONE)
  );

  await page.goto("/sales");
  const line = { charged: "35,00", option: MUG, quantity: 3, search: "Caneca" };
  await fillSale(page, [line, line], []);
  const href = `/inventory?entrada=${product.variantId}&de=venda&quantidade=2`;
  const first = page.getByRole("group", { exact: true, name: "Item 1" });
  const second = page.getByRole("group", { exact: true, name: "Item 2" });
  await expect(first).toContainText("Acima do saldo (4)");
  await expect(second).toContainText("Acima do saldo (4)");
  await expect(first.getByRole("link", { name: ENTRY_LINK })).toHaveAttribute(
    "href",
    href
  );
  const secondLink = second.getByRole("link", { name: ENTRY_LINK });
  await expect(secondLink).toHaveAttribute("href", href);

  await secondLink.click();
  await expect(
    page.getByRole("heading", { name: "Receber estoque" })
  ).toBeVisible();
  await expect(page.getByLabel("Quantidade recebida")).toHaveValue("2");
  expect(await movements(sql, product.variantId)).toBe(1);
});

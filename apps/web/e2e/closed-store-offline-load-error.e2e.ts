/// <reference lib="dom" />
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import {
  CLOSED_STORE_ID,
  closingStore,
  fixClosedStoreClock,
} from "./closed-store-fixture";
import { serveHealth, WORKER_MARK } from "./worker-mark";

const PATH = `/loja-encerrada?loja=${CLOSED_STORE_ID}`;
const SESSION_USER = { email: "dona@exemplo.test", id: "u", name: "Ana Dona" };
const OFFLINE_NOTICE =
  "Sem conexão. Para baixar seus dados, encerrar ou desfazer o encerramento é preciso ter conexão. Nada fica guardado para depois.";
const LOAD_FAILED_OFFLINE = "Não foi possível carregar os dados da loja.";
const CHECK_CONNECTION = "Verifique a conexão";

const rpc = (json: unknown) => ({
  body: JSON.stringify({ json, meta: [] }),
  contentType: "application/json",
  headers: { ...WORKER_MARK },
  status: 200,
});

/**
 * The Worker is unreachable while `network.cut` is true: every call of the page and the health probe fail the way a
 * dropped connection fails, so the page learns it is offline from the probe, as it does outside a test.
 */
async function openWithoutConnection(page: Page) {
  const network: { cut: boolean } = { cut: true };
  await serveHealth(page, () => network.cut);
  await page.route("**/api/auth/get-session", (route) =>
    network.cut
      ? route.abort("internetdisconnected")
      : route.fulfill({
          body: JSON.stringify({ session: { id: "s" }, user: SESSION_USER }),
          contentType: "application/json",
          headers: { ...WORKER_MARK },
        })
  );
  await page.route("**/rpc/**", (route) => {
    if (network.cut) {
      return route.abort("internetdisconnected");
    }
    const procedure = new URL(route.request().url()).pathname.replace(
      "/rpc/",
      ""
    );
    if (procedure === "organization/closedStatus") {
      return route.fulfill(rpc({ organization: closingStore() }));
    }
    if (procedure === "dataExport/listClosed") {
      return route.fulfill(rpc({ exports: [] }));
    }
    return route.abort("internetdisconnected");
  });
  await page.goto(PATH);
  return network;
}

const pageText = (page: Page) => page.locator("body");
const loadFailed = (page: Page) =>
  page.getByRole("alert").filter({ hasText: LOAD_FAILED_OFFLINE });
const offlineNotice = (page: Page) => page.getByText(OFFLINE_NOTICE);

test.beforeEach(async ({ page }) => {
  await fixClosedStoreClock(page);
});

test("sem conexão ao abrir: a faixa de conexão aparece uma vez e a linha de erro não repete o pedido de conexão (AC-1)", async ({
  page,
}) => {
  await openWithoutConnection(page);

  await expect(loadFailed(page)).toBeVisible();
  await expect(offlineNotice(page)).toBeVisible({ timeout: 20_000 });
  await expect(offlineNotice(page)).toHaveCount(1);
  await expect(pageText(page)).not.toContainText(CHECK_CONNECTION);
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "Loja do teste está encerrada",
    })
  ).toHaveCount(0);
});

test("a conexão volta: Tentar novamente leva ao painel carregado e a faixa some (AC-2)", async ({
  page,
}) => {
  const network = await openWithoutConnection(page);
  await expect(offlineNotice(page)).toBeVisible({ timeout: 20_000 });
  await expect(loadFailed(page)).toBeVisible();

  network.cut = false;
  await expect(offlineNotice(page)).toHaveCount(0, { timeout: 20_000 });

  await page.getByRole("button", { name: "Tentar novamente" }).click();
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "Loja do teste está encerrada",
    })
  ).toBeVisible();
  await expect(loadFailed(page)).toHaveCount(0);
  await expect(offlineNotice(page)).toHaveCount(0);
});

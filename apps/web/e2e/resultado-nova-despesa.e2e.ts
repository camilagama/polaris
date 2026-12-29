/// <reference lib="dom" />

import { expect, type Page, test } from "@playwright/test";
import { FakeReportServer, FIXTURE } from "./dashboard/shared";
import { json, serve } from "./shell-server";
import { WORKER_MARK } from "./worker-mark";

/**
 * "Nova despesa" of the empty Resultado loads Despesas as another page with the form of a new expense open. The app is
 * the real shell (router and both screens) in both projects: on the phone the dialog has a step of its own in the history.
 */
async function openEmptyResult(page: Page) {
  const server = new FakeReportServer();
  server.fixture = { ...FIXTURE, "2026-10": { expenses: [], sales: [] } };
  await page.clock.setFixedTime(new Date(server.now));
  await serve(page);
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
  await page.goto("/dashboard");
}

const newExpenseLink = (page: Page) =>
  page.getByRole("link", { exact: true, name: "Nova despesa" });
const newExpenseDialog = (page: Page) =>
  page.getByRole("dialog", { name: "Nova despesa" });
const titleButton = (page: Page) =>
  page.getByRole("button", { exact: true, name: "Nova despesa" });
const address = (page: Page) => {
  const url = new URL(page.url());
  return `${url.pathname}${url.search}`;
};
const onDialogStep = (page: Page) =>
  page.evaluate(() => Boolean(window.history.state?.polarisDialog));

test("Nova despesa do Resultado vazio abre o formulário, e o voltar leva ao Resultado sem passo a mais", async ({
  page,
}) => {
  await openEmptyResult(page);
  await newExpenseLink(page).click();
  await expect(newExpenseDialog(page)).toBeVisible();
  await expect.poll(() => address(page)).toBe("/expenses");

  await newExpenseDialog(page)
    .getByRole("button", { name: "Cancelar" })
    .click();
  await expect(newExpenseDialog(page)).toHaveCount(0);
  await expect(titleButton(page)).toBeFocused();
  await expect.poll(() => onDialogStep(page)).toBe(false);

  await page.goBack();
  await expect.poll(() => address(page)).toBe("/dashboard");
  await expect(newExpenseLink(page)).toBeVisible();
});

test("recarregar Despesas aberta por Nova despesa não reabre o formulário", async ({
  page,
}) => {
  await openEmptyResult(page);
  await newExpenseLink(page).click();
  await expect(newExpenseDialog(page)).toBeVisible();
  await expect.poll(() => address(page)).toBe("/expenses");

  await page.reload();
  await expect(
    page.getByRole("heading", { level: 1, name: "Despesas" })
  ).toBeVisible();
  await expect.poll(() => onDialogStep(page)).toBe(false);
  await expect(newExpenseDialog(page)).toHaveCount(0);

  await page.goBack();
  await expect.poll(() => address(page)).toBe("/dashboard");
});

test("com o formulário aberto pelo link, o voltar do celular o fecha antes de sair de Despesas", async ({
  isMobile,
  page,
}) => {
  await openEmptyResult(page);
  await newExpenseLink(page).click();
  await expect(newExpenseDialog(page)).toBeVisible();
  // only the phone's full-screen dialog has a step of its own
  await expect.poll(() => onDialogStep(page)).toBe(isMobile);

  await page.goBack();
  if (isMobile) {
    await expect(newExpenseDialog(page)).toHaveCount(0);
    await expect.poll(() => address(page)).toBe("/expenses");
    await expect.poll(() => onDialogStep(page)).toBe(false);
    await page.goBack();
  }
  await expect.poll(() => address(page)).toBe("/dashboard");
});

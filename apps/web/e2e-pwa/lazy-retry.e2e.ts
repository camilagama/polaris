/// <reference lib="dom" />
import { expect } from "@playwright/test";
import { runClockFor } from "../e2e/run-clock-for";
import { RELOAD_WINDOW_MS } from "../src/app-shell/chunk-load-error";
import { test } from "./support";
import { serveEntry } from "./ui-entry-states";
import { serveHome } from "./ui-home-states";

/**
 * A screen whose chunk did not download. The worker is blocked so the page's own routes see the chunk requests.
 * The Início is the screen: its chunk fails on the way in; the page reloads once by itself, and if the chunk is
 * still missing the panel shows, whose way out is "Tentar novamente". The Entrada (`/entrar`) behaves the same:
 * nothing of it has mounted when its chunk fails, so it reloads once by itself too.
 */
test.use({ serviceWorkers: "block" });

const HOME_CHUNK = "**/assets/home-page-*.js";
const SIGN_IN_CHUNK = "**/assets/sign-in-page-*.js";
const FAILED_TITLE = "Esta tela não abriu";
const RELOAD_MARK = "polaris:chunk-reload-at";

test("um pedaço da tela que não baixou: a página recarrega sozinha uma vez e o Início abre, sem clique e sem a tela de erro", async ({
  buildVersion,
  page,
}) => {
  buildVersion("1");
  await serveHome(page, { signedIn: true });
  let asked = 0;
  await page.route(HOME_CHUNK, (route) => {
    asked += 1;
    return asked === 1 ? route.abort("failed") : route.fallback();
  });
  await page.goto("/");
  await expect(page.getByRole("region", { name: "Hoje" })).toContainText("R$", {
    timeout: 20_000,
  });
  await expect(page.getByText(FAILED_TITLE)).toHaveCount(0);
  expect(asked).toBe(2);
});

test("se o pedaço continua faltando depois da recarga sozinha, o painel aparece; um clique logo depois não recarrega; passado um tempo, recarrega e recupera", async ({
  buildVersion,
  page,
}) => {
  buildVersion("1");
  await page.clock.install();
  await serveHome(page, { signedIn: true });
  let asked = 0;
  await page.route(HOME_CHUNK, (route) => {
    asked += 1;
    return asked <= 2 ? route.abort("failed") : route.fallback();
  });
  await page.goto("/");
  // the reload by itself (no click) asks for the chunk again and it fails again: the panel stays, no second reload
  await expect.poll(() => asked, { timeout: 20_000 }).toBe(2);
  await expect(page.getByText(FAILED_TITLE)).toBeVisible({ timeout: 20_000 });
  await expect(
    page.getByRole("button", { name: "Tentar novamente" })
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Ir para o Início" })
  ).toBeVisible();
  await page.evaluate(() => {
    (window as unknown as { stillHere: boolean }).stillHere = true;
  });

  // click right after the reload by itself: no reload (the page is the same), the panel stays
  await page.getByRole("button", { name: "Tentar novamente" }).click();
  await runClockFor(page, 500);
  await expect(page.getByText(FAILED_TITLE)).toBeVisible();
  expect(
    await page.evaluate(
      () => (window as unknown as { stillHere?: boolean }).stillHere
    )
  ).toBe(true);

  // one millisecond short of the window the click still does not reload; past it (the exact boundary is the unit test of chunk-load-error) it does and recovers
  const markedAt = Number(
    await page.evaluate((key) => sessionStorage.getItem(key), RELOAD_MARK)
  );
  expect(markedAt).toBeGreaterThan(0);
  await page.clock.pauseAt(markedAt + RELOAD_WINDOW_MS - 1);
  await page.getByRole("button", { name: "Tentar novamente" }).click();
  await runClockFor(page, 500);
  await expect(page.getByText(FAILED_TITLE)).toBeVisible();
  expect(
    await page.evaluate(
      () => (window as unknown as { stillHere?: boolean }).stillHere
    )
  ).toBe(true);
  expect(asked).toBe(2);
  await page.clock.fastForward(1);
  await page.clock.resume();
  await page.getByRole("button", { name: "Tentar novamente" }).click();
  await expect(page.getByRole("region", { name: "Hoje" })).toContainText("R$", {
    timeout: 20_000,
  });
  expect(asked).toBe(3);
});

test("um pedaço da Entrada que não baixou: a página recarrega sozinha uma vez e o Entrar abre, sem clique e sem a tela de erro", async ({
  buildVersion,
  page,
}) => {
  buildVersion("1");
  await serveEntry(page);
  let asked = 0;
  await page.route(SIGN_IN_CHUNK, (route) => {
    asked += 1;
    return asked === 1 ? route.abort("failed") : route.fallback();
  });
  await page.goto("/entrar");
  await expect(
    page.getByRole("heading", { level: 1, name: "Entrar" })
  ).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(FAILED_TITLE)).toHaveCount(0);
  expect(asked).toBe(2);
});

test("se o pedaço da Entrada continua faltando depois da recarga sozinha, o painel aparece e a página não recarrega de novo", async ({
  buildVersion,
  page,
}) => {
  buildVersion("1");
  await page.clock.install();
  await serveEntry(page);
  await page.route("**/rpc/settle", (route) =>
    route.fulfill({ body: "{}", contentType: "application/json" })
  );
  let asked = 0;
  await page.route(SIGN_IN_CHUNK, (route) => {
    asked += 1;
    return route.abort("failed");
  });
  await page.goto("/entrar");
  await expect.poll(() => asked, { timeout: 20_000 }).toBe(2);
  await expect(page.getByText(FAILED_TITLE)).toBeVisible({ timeout: 20_000 });
  await expect(
    page.getByRole("button", { name: "Tentar novamente" })
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Ir para o Início" })
  ).toBeVisible();
  await runClockFor(page, RELOAD_WINDOW_MS + 1000);
  await expect(page.getByText(FAILED_TITLE)).toBeVisible();
  expect(asked).toBe(2);
});

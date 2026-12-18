/// <reference lib="dom" />
import type { Page, Route } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { skipOutsideChromium } from "../e2e/reflow";
import {
  DETAIL_SALE_ID,
  fixSaleDetailClock,
  saleDetailAnswers,
} from "./sale-detail-fixture";
import { showScreenAlone } from "./show-screen-alone";
import { serveLabWorker, WORKER_MARK } from "./worker-mark";

/**
 * The line of the title of the sale detail has the width of the receipt (42 rem) until the second column enters at
 * 1280 px, so "Ações" ends on the receipt's frame and not on the page's edge; from 1280 px the line is as wide as the
 * content. Loading and read error draw the same line, already as wide as the receipt.
 */
skipOutsideChromium();

test.beforeEach(({ browserName }, testInfo) => {
  test.skip(
    browserName !== "chromium" || testInfo.project.name !== "chromium-desktop",
    "the test sets its own viewport"
  );
});

const RECEIPT_REM = 42;
const BASE_FONT = 16;
const RECEIPT_WIDTH = RECEIPT_REM * BASE_FONT;
const ONE_PIXEL = 1;
const RPC_PREFIX = /^.*\/rpc\//;
const READY_TIMEOUT = 20_000;
const ERROR_TIMEOUT = 30_000;
const TEST_TIMEOUT = READY_TIMEOUT + ERROR_TIMEOUT + READY_TIMEOUT;

test.setTimeout(TEST_TIMEOUT);

type Mode = "error" | "loading" | "ready";

async function serveSale(page: Page, mode: Mode) {
  const answers = saleDetailAnswers({ withReturn: true });
  await page.route("**/rpc/{sale,customer}/**", (route: Route) => {
    const procedure = new URL(route.request().url()).pathname.replace(
      RPC_PREFIX,
      ""
    );
    if (procedure === "sale/get" && mode === "loading") {
      return new Promise<void>(() => undefined);
    }
    const answer = answers[procedure];
    return answer === undefined ||
      (procedure === "sale/get" && mode === "error")
      ? route.abort("internetdisconnected")
      : route.fulfill({
          body: JSON.stringify({ json: answer, meta: [] }),
          contentType: "application/json",
          headers: { ...WORKER_MARK },
        });
  });
}

const SCHEMES = ["claro", "escuro"] as const;
type Scheme = (typeof SCHEMES)[number];

async function openDetail(
  page: Page,
  width: number,
  mode: Mode,
  scheme: Scheme
) {
  await page.emulateMedia({
    colorScheme: scheme === "escuro" ? "dark" : "light",
  });
  await page.setViewportSize({ height: 800, width });
  await fixSaleDetailClock(page);
  await serveSale(page, mode);
  await serveLabWorker(page);
  await page.goto(
    `/offline-screens-lab?screen=sale-detail&saleId=${DETAIL_SALE_ID}`
  );
  await page.getByLabel("Usuário").fill(`titulo-${crypto.randomUUID()}`);
  await page.getByRole("button", { exact: true, name: "Iniciar" }).click();
  await page
    .getByTestId("message")
    .filter({ hasText: "Iniciar: ok (ready)" })
    .waitFor({ timeout: READY_TIMEOUT });
  await page
    .getByRole("heading", { exact: true, level: 1, name: "Detalhe da venda" })
    .waitFor();
  if (mode === "ready") {
    await page.getByRole("button", { exact: true, name: "Ações" }).waitFor();
    await page.getByText("Ângela Souza").first().waitFor();
  } else if (mode === "loading") {
    await page
      .getByRole("status")
      .getByText("Carregando venda…")
      .waitFor({ state: "attached" });
  } else {
    await page
      .getByRole("button", { name: "Tentar novamente" })
      .waitFor({ timeout: ERROR_TIMEOUT });
  }
  await showScreenAlone(page);
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.classList.contains("dark"))
    )
    .toBe(scheme === "escuro");
}

interface Box {
  left: number;
  right: number;
  top: number;
}

async function boxOf(locator: ReturnType<Page["locator"]>): Promise<Box> {
  const box = await locator.evaluate((node) => {
    const rect = node.getBoundingClientRect();
    return { left: rect.left, right: rect.right, top: rect.top };
  });
  return box;
}

const titleLine = (page: Page) => page.locator("[data-title-line]");

async function measureReady(page: Page) {
  const line = titleLine(page);
  const lineBox = await boxOf(line);
  const parentBox = await boxOf(line.locator("xpath=.."));
  const actions = await boxOf(
    page.getByRole("button", { exact: true, name: "Ações" })
  );
  const receipt = await boxOf(
    page.getByRole("region", { exact: true, name: "Venda" })
  );
  return {
    actions,
    line: lineBox,
    parent: parentBox,
    receipt,
  };
}

for (const scheme of SCHEMES) {
  for (const width of [720, 960, 1024, 1279]) {
    test(`a ${width} px o "Ações" termina na borda direita do recibo, tema ${scheme}`, async ({
      page,
    }) => {
      await openDetail(page, width, "ready", scheme);
      const ready = await measureReady(page);
      expect(ready.receipt.right - ready.receipt.left).toBeLessThanOrEqual(
        RECEIPT_WIDTH + ONE_PIXEL
      );
      expect(
        Math.abs(ready.actions.right - ready.receipt.right)
      ).toBeLessThanOrEqual(ONE_PIXEL);
      expect(ready.line.left).toBeCloseTo(ready.receipt.left, 0);
    });
  }

  test(`a 1280 px o "Ações" fica na borda direita do conteúdo, além do recibo, tema ${scheme}`, async ({
    page,
  }) => {
    await openDetail(page, 1280, "ready", scheme);
    const ready = await measureReady(page);
    expect(Math.abs(ready.line.right - ready.parent.right)).toBeLessThanOrEqual(
      ONE_PIXEL
    );
    expect(
      Math.abs(ready.actions.right - ready.parent.right)
    ).toBeLessThanOrEqual(ONE_PIXEL);
    expect(ready.actions.right).toBeGreaterThan(
      ready.receipt.right + BASE_FONT
    );
  });

  for (const mode of ["loading", "error"] as const) {
    test(`a 1024 px a linha do título de "${mode}" já tem a largura do recibo, no mesmo lugar, tema ${scheme}`, async ({
      page,
    }) => {
      await openDetail(page, 1024, mode, scheme);
      const line = await boxOf(titleLine(page));
      const parent = await boxOf(titleLine(page).locator("xpath=.."));
      expect(line.left).toBeCloseTo(parent.left, 0);
      expect(line.top).toBeCloseTo(parent.top, 0);
      expect(line.right - line.left).toBeCloseTo(RECEIPT_WIDTH, 0);
    });
  }

  test(`a 1280 px a linha do título de carregando tem a largura do conteúdo, tema ${scheme}`, async ({
    page,
  }) => {
    await openDetail(page, 1280, "loading", scheme);
    const line = await boxOf(titleLine(page));
    const parent = await boxOf(titleLine(page).locator("xpath=.."));
    expect(line.right).toBeCloseTo(parent.right, 0);
    expect(line.left).toBeCloseTo(parent.left, 0);
  });
}

/// <reference lib="dom" />

import type { Locator, Page } from "@playwright/test";
import { addDays, localDate, monthStart } from "../calendar";
import { seedDatedSale } from "../dated-sales";
import { expect, type Journey, openJourney, testNow, test } from "../fixtures";
import { seedProduct, seedStock } from "../seed";

const ZONE = "America/Sao_Paulo";
const SALES_OF_PERIOD = /^Vendas /;
const SALES_OF_MONTH = /^Vendas em /;
const PERIOD_BUTTON_NAME = /^Período: .+, editar$/;
const ENTRANCE_MS = 200;
const READ_DAYS_BACK = 10;
const LOADING_NEW_PERIOD =
  /^Mostrando .+ até o novo período carregar\.$|^Atualizando…$/;

interface Started {
  changed: boolean;
  duration: string;
  name: string;
  value: string;
}

declare global {
  interface Window {
    rowMoves?: () => string[];
    started?: Started[];
  }
}

function recordEntrances() {
  window.started = [];
  document.addEventListener(
    "animationstart",
    (event) => {
      const { target } = event;
      if (!(target instanceof Element)) {
        return;
      }
      const value = target.closest("[data-kpi-value]");
      if (!value) {
        return;
      }
      window.started?.push({
        changed: target.hasAttribute("data-figure-changed"),
        duration: getComputedStyle(target).animationDuration,
        name: (event as AnimationEvent).animationName,
        value: value.textContent?.trim() ?? "",
      });
    },
    true
  );
}

/**
 * A shop with a sale of 2 candles today (R$ 90,00) and one of a candle on the last day of the previous month (R$ 45,00),
 * or, with `readDay`, on that many days back (a day the 30-day sparkline reaches, whatever the day of the month is: the
 * last day of the previous month is 30 or 31 days back at the end of a month).
 */
async function seedStore(journey: Journey, readDay?: number): Promise<void> {
  const organizationId = journey.organizationId as string;
  const { rpc } = journey.user;
  const today = localDate(testNow(), ZONE);
  const earlierDay =
    readDay === undefined
      ? addDays(monthStart(today), -1)
      : addDays(today, -readDay);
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
    10,
    "12.00",
    earlierDay
  );
  await seedDatedSale(
    journey,
    [{ price: "45.00", quantity: 1, variantId: candle.variantId }],
    `${earlierDay}T15:00:00.000Z`
  );
  await seedDatedSale(
    journey,
    [{ price: "45.00", quantity: 2, variantId: candle.variantId }],
    new Date(testNow()).toISOString()
  );
}

async function startedOnFigures(page: Page): Promise<Started[]> {
  return await page.evaluate(() => window.started ?? []);
}

/**
 * A click that leaves the page where it is, on a button that is whole in the view. Refused by an element still in
 * motion (the popup's entrance), a click of Playwright is tried again with another scroll alignment each time, and
 * `block: "start"` scrolls the page by itself, which reads as the card jumping.
 */
async function clickInPlace(button: Locator): Promise<void> {
  await expect(button).toBeInViewport({ ratio: 1 });
  await button.click({ scroll: "none" });
}

async function openPeriod(page: Page): Promise<void> {
  await clickInPlace(page.getByRole("button", { name: PERIOD_BUTTON_NAME }));
  await expect(page.getByRole("dialog", { name: "Período" })).toBeVisible();
}

async function lastMonth(page: Page): Promise<void> {
  await clickInPlace(
    page
      .getByRole("group", { name: "Atalhos do período" })
      .getByRole("button", { exact: true, name: "Mês passado" })
  );
}

/**
 * Each move of the row of cards or of a value in it, with the scroll of the page and the blocks above the row, for the
 * failure of the value's place.
 * A block is named by its markup only: its text and its labels can carry the store's data.
 */
function recordRowMoves() {
  const moves: string[] = [];
  let last = "";
  const nameOf = (block: Element) =>
    [
      block.tagName.toLowerCase(),
      ...block
        .getAttributeNames()
        .filter((name) => name.startsWith("data-") && name !== "data-slot"),
      ...["id", "data-slot", "role", "class"]
        .filter((name) => block.hasAttribute(name))
        .map((name) => `${name}="${block.getAttribute(name)?.slice(0, 60)}"`),
    ].join(" ");
  const describe = (block: Element, rowEnd: number): string[] => {
    // a `display: contents` wrapper has no box of its own: what takes the room is inside it
    if (block.getClientRects().length === 0) {
      return [...block.children].flatMap((child) => describe(child, rowEnd));
    }
    const { height, y } = block.getBoundingClientRect();
    // what ends below the row stands beside it (the sidebar) and cannot push it
    return height > 1 && y + height <= rowEnd
      ? [`\n  y=${y} h=${height} <${nameOf(block)}>`]
      : [];
  };
  const look = () => {
    const row = document.querySelector("[data-kpi-row]");
    if (!row) {
      return;
    }
    const { bottom, y } = row.getBoundingClientRect();
    const above: string[] = [];
    for (
      let node: Element | null = row;
      node && node !== document.body;
      node = node.parentElement
    ) {
      for (
        let sibling = node.previousElementSibling;
        sibling;
        sibling = sibling.previousElementSibling
      ) {
        above.push(...describe(sibling, bottom));
      }
    }
    const values = [...row.querySelectorAll("[data-kpi-value]")].map(
      (value) => value.getBoundingClientRect().y
    );
    const now = `row y=${y} scrollY=${window.scrollY} values y=${values.join(",")}${above.join("")}`;
    if (now !== last) {
      last = now;
      moves.push(`${Math.round(performance.now())} ms: ${now}`);
    }
  };
  new MutationObserver(look).observe(document, {
    attributes: true,
    characterData: true,
    childList: true,
    subtree: true,
  });
  document.addEventListener("scroll", look, true);
  look();
  window.rowMoves = () => {
    look();
    return moves;
  };
}

async function openResultado(page: Page): Promise<void> {
  await page.addInitScript(recordEntrances);
  await page.goto("/dashboard");
  await expect(
    page.getByRole("region", { name: SALES_OF_MONTH })
  ).toContainText("R$ 90,00");
}

test("desktop: o valor novo entra inteiro com um fade de 200 ms, sem contador de dígitos e sem entrada na primeira vez", async ({
  browser,
}, testInfo) => {
  const journey = await openJourney(browser, testInfo, "valor-kpi", {
    organization: { timezone: ZONE },
  });
  await seedStore(journey);
  const { page } = journey;
  await openResultado(page);
  expect(await startedOnFigures(page), "o valor nasce pronto").toEqual([]);
  await expect(page.locator("[data-figure-changed]")).toHaveCount(0);
  // installed with the screen already open: it reads the layout at each mutation, which the opening does not pay for
  await page.evaluate(recordRowMoves);
  const salesCard = page.getByRole("region", { name: SALES_OF_MONTH });
  const before = await salesCard.locator("[data-kpi-value]").boundingBox();
  const cardBefore = await salesCard.boundingBox();

  await openPeriod(page);
  await lastMonth(page);
  const sales = page.getByRole("region", { name: SALES_OF_PERIOD }).first();
  await expect(sales).toContainText("R$ 45,00");
  await expect
    .poll(async () => (await startedOnFigures(page)).length)
    .toBeGreaterThan(0);
  const started = await startedOnFigures(page);
  expect(
    started.every((entry) => entry.changed),
    "só o valor que mudou entra"
  ).toBe(true);
  expect(started.map((entry) => entry.name)).toContain("enter");
  for (const entry of started) {
    expect(entry.duration, `${entry.value}: duração`).toBe(
      `${ENTRANCE_MS / 1000}s`
    );
  }
  expect(
    started.some((entry) => entry.value === "R$ 45,00"),
    "o valor que entra já é o final"
  ).toBe(true);

  expect(await page.locator("number-flow-react").count()).toBe(0);
  expect(await page.locator("[data-animated-figure]").count()).toBe(0);
  expect(await page.locator("[data-figure-counting]").count()).toBe(0);
  const value = sales.locator("[data-kpi-value]");
  await expect(value).toHaveText("R$ 45,00");
  await expect(value.locator("[aria-hidden=true]")).toHaveCount(0);
  await expect(page.locator("[data-figure-changed]")).toHaveCount(0);

  const afterBox = await value.boundingBox();
  const cardAfter = await sales.boundingBox();
  expect(
    Math.abs((afterBox?.height ?? 0) - (before?.height ?? -1))
  ).toBeLessThan(1);
  const moves = await page.evaluate(() => window.rowMoves?.() ?? []);
  expect(
    Math.abs((afterBox?.y ?? 0) - (before?.y ?? -1)),
    `y ${before?.y} -> ${afterBox?.y}\n${moves.join("\n")}`
  ).toBeLessThan(1);
  expect(
    Math.abs((cardAfter?.height ?? 0) - (cardBefore?.height ?? -1))
  ).toBeLessThan(1);
});

test("celular (< 760 px): o valor troca na hora, sem animação", async ({
  browser,
}, testInfo) => {
  const journey = await openJourney(browser, testInfo, "valor-kpi-toque", {
    device: {
      deviceScaleFactor: 2,
      hasTouch: true,
      isMobile: true,
      viewport: { height: 740, width: 360 },
    },
    organization: { timezone: ZONE },
  });
  await seedStore(journey);
  const { page } = journey;
  await openResultado(page);
  await openPeriod(page);
  await lastMonth(page);
  await expect(
    page.getByRole("region", { name: SALES_OF_PERIOD }).first()
  ).toContainText("R$ 45,00");
  await expect(
    page
      .getByRole("region", { name: SALES_OF_PERIOD })
      .first()
      .locator("[data-kpi-value]")
  ).toHaveText("R$ 45,00");
  expect(await startedOnFigures(page)).toEqual([]);
});

test("movimento reduzido: o valor troca na hora, sem animação", async ({
  browser,
}, testInfo) => {
  const journey = await openJourney(browser, testInfo, "valor-kpi-reduzido", {
    organization: { timezone: ZONE },
  });
  await seedStore(journey);
  const { page } = journey;
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openResultado(page);
  await openPeriod(page);
  await lastMonth(page);
  await expect(
    page
      .getByRole("region", { name: SALES_OF_PERIOD })
      .first()
      .locator("[data-kpi-value]")
  ).toHaveText("R$ 45,00");
  expect(await startedOnFigures(page)).toEqual([]);
});

test("valores escondidos: a troca não anima e mostrar de novo não toca a entrada", async ({
  browser,
}, testInfo) => {
  const journey = await openJourney(browser, testInfo, "valor-kpi-escondido", {
    organization: { timezone: ZONE },
  });
  await seedStore(journey);
  const { page } = journey;
  await page.addInitScript(() => {
    window.localStorage.setItem("polaris-valores", "escondidos");
  });
  await page.addInitScript(recordEntrances);
  await page.goto("/dashboard");
  await expect(
    page.getByRole("button", { name: "Esconder valores" })
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("[data-kpi-value]").first()).toContainText("R$");
  const periodButton = page.getByRole("button", { name: PERIOD_BUTTON_NAME });
  const periodBefore = await periodButton.textContent();
  await openPeriod(page);
  await lastMonth(page);
  await expect(periodButton).not.toHaveText(periodBefore ?? "");
  await expect(page.getByText(LOADING_NEW_PERIOD)).toHaveCount(0);
  await page.getByRole("button", { name: "Esconder valores" }).click();
  await expect(
    page.getByRole("region", { name: SALES_OF_PERIOD }).first()
  ).toContainText("R$ 45,00");
  await expect(page.locator("[data-figure-changed]")).toHaveCount(0);
  expect(await startedOnFigures(page)).toEqual([]);
});

test("início, no desktop: o valor nasce pronto, sem entrada e sem contador de dígitos", async ({
  browser,
}, testInfo) => {
  const journey = await openJourney(browser, testInfo, "valor-kpi-inicio", {
    organization: { timezone: ZONE },
  });
  await seedStore(journey);
  const { page } = journey;
  await page.addInitScript(recordEntrances);
  await page.goto("/");
  const today = page.getByRole("region", { name: "Vendas hoje" });
  await expect(today.locator("[data-kpi-value]")).toHaveText("R$ 90,00");
  await expect(page.locator("[data-figure-changed]")).toHaveCount(0);
  expect(await startedOnFigures(page)).toEqual([]);
  expect(await page.locator("number-flow-react").count()).toBe(0);
});

test("leitura do minigráfico, no desktop: cada dia lido troca o valor na hora, sem entrada, e a volta ao repouso também", async ({
  browser,
}, testInfo) => {
  const journey = await openJourney(browser, testInfo, "valor-kpi-leitura", {
    organization: { timezone: ZONE },
  });
  await seedStore(journey, READ_DAYS_BACK);
  const { page } = journey;
  await page.addInitScript(recordEntrances);
  await page.goto("/");
  const today = page.locator('[aria-labelledby="home-today"]');
  const value = today.locator("[data-kpi-value]");
  await expect(value).toHaveText("R$ 90,00");
  const slider = today.getByRole("slider", {
    name: "Vendas por dia, últimos 30 dias",
  });
  await slider.focus();
  await slider.press("Home");
  await expect(value).not.toHaveText("R$ 90,00");
  await slider.press("End");
  await expect(value).toHaveText("R$ 90,00");
  const max = Number(await slider.getAttribute("max"));
  await slider.fill(String(max - READ_DAYS_BACK));
  await expect(value).toHaveText("R$ 45,00");
  await expect(page.locator("[data-figure-changed]")).toHaveCount(0);
  await slider.blur();
  await expect(value).toHaveText("R$ 90,00");
  await expect(page.locator("[data-figure-changed]")).toHaveCount(0);
  expect(
    await startedOnFigures(page),
    "nenhuma entrada ao ler os dias nem ao voltar"
  ).toEqual([]);
});

test("leitura do minigráfico no Resultado, no desktop: o valor do dia troca sem entrada", async ({
  browser,
}, testInfo) => {
  const journey = await openJourney(
    browser,
    testInfo,
    "valor-kpi-leitura-res",
    {
      organization: { timezone: ZONE },
    }
  );
  await seedStore(journey, READ_DAYS_BACK);
  const { page } = journey;
  await page.addInitScript(recordEntrances);
  // the card draws the sparkline from 3 days of period, which "Este mês" has only from the 3rd: 30 days always has it
  await page.goto("/dashboard?periodo=30-dias");
  const sales = page.getByRole("region", { name: SALES_OF_PERIOD }).first();
  await expect(sales).toContainText("R$ 135,00");
  const slider = sales.getByRole("slider");
  await slider.focus();
  await slider.press("Home");
  await expect(sales.locator("[data-kpi-value]")).not.toHaveText("R$ 135,00");
  await slider.press("End");
  await expect(sales.locator("[data-kpi-value]")).toHaveText("R$ 135,00");
  await expect(page.locator("[data-figure-changed]")).toHaveCount(0);
  expect(await startedOnFigures(page)).toEqual([]);
});

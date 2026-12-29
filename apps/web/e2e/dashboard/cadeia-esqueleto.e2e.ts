/// <reference lib="dom" />
import { expect, type Locator, type Page, test } from "@playwright/test";
import {
  COMPLETE_MONTH,
  chain,
  FakeReportServer,
  kpiCards,
  openDashboard,
  placeOf,
  SIZES,
  settled,
} from "./shared";

/** The skeleton has the lines of a period with no expense linked to a sale. */
const NO_LINKED_MONTH = {
  ...COMPLETE_MONTH,
  expenses: COMPLETE_MONTH.expenses.filter((expense) => !expense.linked),
};

const COSTS_TITLE = "Para onde vão os custos";
const TOLERANCE = 1;
const CLS_CEILING = 0.01;
const PLANTED_FAILURE = /altura da linha 4|altura do cartão|fim do cartão/;

interface Place {
  height: number;
  top: number;
}

interface ChainPlaces {
  action: Place;
  bottom: number;
  card: Place;
  costs: Place;
  kpiRow: Place;
  rows: Place[];
}

const skeletonCard = (page: Page) =>
  page
    .locator('[data-slot="card-frame"][aria-hidden="true"]')
    .filter({ has: page.locator("tbody tr") });

async function placesIn(
  page: Page,
  card: Locator,
  rows: Locator,
  costs: Locator,
  action: Locator
): Promise<ChainPlaces> {
  await settled(page);
  const place = await placeOf(card);
  return {
    action: await placeOf(action),
    bottom: place.top + place.height,
    card: place,
    costs: await placeOf(costs.locator("..")),
    kpiRow: await placeOf(page.locator("[data-kpi-row]").first()),
    rows: await rows.evaluateAll((list) =>
      list.map((row) => {
        const box = row.getBoundingClientRect();
        return { height: box.height, top: box.top + window.scrollY };
      })
    ),
  };
}

const skeletonPlaces = (page: Page) =>
  placesIn(
    page,
    skeletonCard(page),
    skeletonCard(page).locator("tbody tr"),
    skeletonCard(page).getByText(COSTS_TITLE),
    skeletonCard(page).locator(
      '[data-slot="block-header"] [data-slot="skeleton"]'
    )
  );

const readyPlaces = (page: Page) =>
  placesIn(
    page,
    chain(page),
    chain(page).locator("tbody tr"),
    chain(page).getByText(COSTS_TITLE),
    chain(page).getByRole("link", { name: "Ver despesas" })
  );

function expectNear(label: string, ready: number, skeleton: number) {
  expect(
    Math.abs(ready - skeleton),
    `${label}: ${skeleton} px no esqueleto, ${ready} px pronto`
  ).toBeLessThanOrEqual(TOLERANCE);
}

function expectSameChain(ready: ChainPlaces, skeleton: ChainPlaces) {
  expectNear("topo da faixa de KPIs", ready.kpiRow.top, skeleton.kpiRow.top);
  expectNear(
    "altura da faixa de KPIs",
    ready.kpiRow.height,
    skeleton.kpiRow.height
  );
  expectNear("topo do cartão", ready.card.top, skeleton.card.top);
  expectNear(
    "topo da ação do cabeçalho",
    ready.action.top,
    skeleton.action.top
  );
  expectNear(
    "altura da ação do cabeçalho",
    ready.action.height,
    skeleton.action.height
  );
  expectNear("altura do cartão", ready.card.height, skeleton.card.height);
  expectNear("fim do cartão (o que vem abaixo)", ready.bottom, skeleton.bottom);
  expect(ready.rows, "linhas da tabela").toHaveLength(skeleton.rows.length);
  for (const [index, row] of ready.rows.entries()) {
    const was = skeleton.rows[index] ?? { height: 0, top: 0 };
    expectNear(`topo da linha ${index + 1}`, row.top, was.top);
    expectNear(`altura da linha ${index + 1}`, row.height, was.height);
  }
  expectNear("topo do bloco de custos", ready.costs.top, skeleton.costs.top);
  expectNear(
    "altura do bloco de custos",
    ready.costs.height,
    skeleton.costs.height
  );
}

async function openHeld(page: Page) {
  await page.addInitScript(() => {
    const holder = window as unknown as { __shift: number };
    holder.__shift = 0;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const shift = entry as PerformanceEntry & {
          hadRecentInput: boolean;
          value: number;
        };
        if (!shift.hadRecentInput) {
          holder.__shift += shift.value;
        }
      }
    }).observe({ buffered: true, type: "layout-shift" });
  });
  const server = new FakeReportServer();
  server.fixture = { "2026-10": NO_LINKED_MONTH };
  const release = server.hold("2026-10");
  await openDashboard(page, server);
  await expect(page.getByText("Carregando o resultado…")).toBeAttached();
  await expect(skeletonCard(page)).toHaveCount(1);
  return release;
}

async function openReady(page: Page, release: () => void) {
  await page.evaluate(() => {
    (window as unknown as { __shift: number }).__shift = 0;
  });
  release();
  await expect(kpiCards(page)).toHaveCount(4);
  await expect(chain(page).locator("tbody tr").first()).toBeVisible();
  await expect(skeletonCard(page)).toHaveCount(0);
  return readyPlaces(page);
}

const shiftOf = (page: Page) =>
  page.evaluate(() => (window as unknown as { __shift: number }).__shift);

test.describe("o esqueleto do cartão da cadeia tem as caixas do pronto (loja completa)", () => {
  for (const size of SIZES) {
    test(`${size.width} px: o cartão, cada linha e o bloco de custos não andam e o CLS fica até 0,01`, async ({
      page,
    }) => {
      await page.setViewportSize(size);
      const release = await openHeld(page);
      const skeleton = await skeletonPlaces(page);
      expect(skeleton.rows.length).toBeGreaterThanOrEqual(12);

      const ready = await openReady(page, release);
      expectSameChain(ready, skeleton);
      expect(await shiftOf(page), "CLS da troca").toBeLessThanOrEqual(
        CLS_CEILING
      );
    });

    test(`${size.width} px: uma linha do esqueleto 2 px mais alta reprova a comparação (controle)`, async ({
      page,
    }) => {
      await page.setViewportSize(size);
      const release = await openHeld(page);
      await skeletonCard(page)
        .locator("tbody tr")
        .nth(3)
        .evaluate((row) => {
          const box = row.querySelector('[data-slot="total-value-skeleton"]');
          (box as HTMLElement).style.height = "22px";
        });
      const skeleton = await skeletonPlaces(page);

      const ready = await openReady(page, release);
      expect(() => expectSameChain(ready, skeleton)).toThrow(PLANTED_FAILURE);
    });
  }
});

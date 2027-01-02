/// <reference lib="dom" />
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import {
  assertNoPageScroll,
  expectReflowFont,
  openReflowViewport,
  reflowTest,
  skipOutsideChromium,
} from "./reflow";
import { serveHealth, WORKER_MARK } from "./worker-mark";

/**
 * The groups of the offer of the Pro ("Cobrança", "Como pagar" and, with Pix Automático, "Quem paga"), with the API
 * answered by the test: the same distance separates one group from the next.
 */
const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const NOW = new Date("2026-10-23T12:00:00-03:00");
const PIX = /Pix Automático/;
/** The space between two groups (`gap-6`) and between the blocks of the form (`gap-4`), in rem. */
const GROUP_SPACE_REM = 1.5;
const FORM_SPACE_REM = 1;

const rpc = (json: unknown) => ({
  body: JSON.stringify({ json, meta: [] }),
  contentType: "application/json",
  headers: { ...WORKER_MARK },
});

const FREE_PLAN = {
  accessEndsAt: null,
  cycleMonths: null,
  kept: { historyMonths: 3, products: 18, sales: 47 },
  limits: { goals: 1, images: 50, variants: 50 },
  method: null,
  nextCharge: null,
  offer: {
    methods: ["card", "pix_automatic"],
    prices: [
      { amount: "249.00", cycleMonths: 12 },
      { amount: "24.90", cycleMonths: 1 },
    ],
  },
  recovery: null,
  refund: null,
  refundPending: false,
  refundWindowEndedOn: null,
  renewalCancelled: false,
  resubscribeFrom: null,
  state: "free",
  trialAvailable: true,
  usage: { goals: 1, images: 12, variants: 38 },
};

async function openOffer(page: Page) {
  await page.clock.setFixedTime(NOW);
  await serveHealth(page);
  await page.route("**/api/auth/get-session", (route) =>
    route.fulfill({
      body: JSON.stringify({ session: { id: "s" }, user: { id: "u" } }),
      contentType: "application/json",
      headers: { ...WORKER_MARK },
    })
  );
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
    if (procedure === "billing/readPlan") {
      return route.fulfill(rpc(FREE_PLAN));
    }
    return route.abort("internetdisconnected");
  });
  await page.goto("/configuracoes?aba=assinatura");
  await expect(group(page, "Como pagar")).toBeVisible();
}

const group = (page: Page, name: string) =>
  page.getByRole("group", { exact: true, name });
const terms = (page: Page) => page.getByTestId("subscription-terms");
const submit = (page: Page) =>
  page.getByRole("button", { name: "Começar os 7 dias grátis" });

async function box(selector: ReturnType<typeof group>) {
  const found = await selector.boundingBox();
  if (!found) {
    throw new Error("the element has no box");
  }
  return { bottom: found.y + found.height, top: found.y };
}

const rem = (page: Page, value: number) =>
  page.evaluate(
    (size) =>
      size *
      Number.parseFloat(getComputedStyle(document.documentElement).fontSize),
    value
  );

/** From the bottom of the last card of a group to the top of the title of the next one. */
async function spaceBetween(page: Page, above: string, below: string) {
  const cards = await box(group(page, above).getByRole("radiogroup"));
  const title = await box(group(page, below).locator("legend"));
  return title.top - cards.bottom;
}

async function expectSameSpaceBetweenGroups(page: Page) {
  await page.getByRole("radio", { name: PIX }).click();
  await expect(group(page, "Quem paga")).toBeVisible();
  const space = await rem(page, GROUP_SPACE_REM);
  expect(await spaceBetween(page, "Cobrança", "Como pagar")).toBeCloseTo(
    space,
    0
  );
  expect(await spaceBetween(page, "Como pagar", "Quem paga")).toBeCloseTo(
    space,
    0
  );
  const payer = await box(group(page, "Quem paga"));
  const charge = await box(terms(page));
  expect(charge.top - payer.bottom).toBeCloseTo(
    await rem(page, FORM_SPACE_REM),
    0
  );
}

skipOutsideChromium();

for (const width of [360, 760, 1280]) {
  test(`oferta com Pix Automático, a ${width} px: "Quem paga" fica de "Como pagar" à mesma distância que "Como pagar" fica de "Cobrança"`, async ({
    page,
  }) => {
    await page.setViewportSize({ height: 800, width });
    await openOffer(page);
    await expectSameSpaceBetweenGroups(page);
  });
}

for (const width of [360, 1280]) {
  test(`oferta com cartão de crédito, a ${width} px: dois grupos, e o bloco da primeira cobrança e o botão nos mesmos espaços`, async ({
    page,
  }) => {
    await page.setViewportSize({ height: 800, width });
    await openOffer(page);
    await expect(group(page, "Quem paga")).toHaveCount(0);
    const groupSpace = await rem(page, GROUP_SPACE_REM);
    const formSpace = await rem(page, FORM_SPACE_REM);
    expect(await spaceBetween(page, "Cobrança", "Como pagar")).toBeCloseTo(
      groupSpace,
      0
    );
    const methods = await box(group(page, "Como pagar"));
    const charge = await box(terms(page));
    const action = await box(submit(page));
    expect(charge.top - methods.bottom).toBeCloseTo(formSpace, 0);
    expect(action.top - charge.bottom).toBeCloseTo(formSpace, 0);
  });
}

test.describe("a 320 px com letra de 20 px", () => {
  reflowTest(
    "a oferta com Pix Automático separa os três grupos por igual e não rola de lado",
    async ({ page }) => {
      await openReflowViewport(page);
      await openOffer(page);
      await expectReflowFont(page);
      await expectSameSpaceBetweenGroups(page);
      await assertNoPageScroll(page);
    }
  );
});

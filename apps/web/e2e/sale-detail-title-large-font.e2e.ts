/// <reference lib="dom" />
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import {
  DETAIL_SALE_ID,
  fixSaleDetailClock,
  saleDetailAnswers,
} from "../e2e-pwa/sale-detail-fixture";
import { setBrowserFont } from "./sale-item-geometry";
import { serveHealth, WORKER_MARK } from "./worker-mark";

/**
 * The title line and the timeline of the sale detail on a narrow window with a large browser font: "Ações" goes under
 * the title when the two do not fit side by side without splitting a word, and the time of an event goes under a name
 * that does not fit beside it.
 * On the real route with the API answered here.
 */
test.skip(
  ({ browserName }) => browserName !== "chromium",
  "`Page.setFontSizes` is a Chrome DevTools command"
);
test.use({ hasTouch: true, isMobile: true });

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const TITLE = "Detalhe da venda";
/** The server confirming this long after the sale is what draws "Confirmada no Polaris". */
const LATE_CONFIRMATION_MS = 5 * 60_000;

type Situation = "cancelled" | "lateConfirmation" | "returned";

const EVENTS: Record<Situation, readonly string[]> = {
  cancelled: ["Cancelada", "Venda feita"],
  lateConfirmation: ["Confirmada no Polaris", "Venda feita"],
  returned: ["Devolução", "Venda feita"],
};

interface DetailRead {
  sale: { sale: { confirmedAt: string; occurredAt: string } };
}

function answersFor(situation: Situation): Record<string, unknown> {
  const answers = saleDetailAnswers({
    situation: situation === "cancelled" ? "cancelled" : undefined,
    withReturn: situation === "returned",
  });
  if (situation !== "lateConfirmation") {
    return answers;
  }
  const read = structuredClone(answers["sale/get"]) as DetailRead;
  read.sale.sale.confirmedAt = new Date(
    Date.parse(read.sale.sale.occurredAt) + LATE_CONFIRMATION_MS
  ).toISOString();
  return { ...answers, "sale/get": read };
}

const answer = (json: unknown) => ({
  body: JSON.stringify(json),
  contentType: "application/json",
  headers: { ...WORKER_MARK },
});

async function openDetail(
  page: Page,
  {
    font,
    situation,
    width,
  }: { font: number; situation: Situation; width: number }
) {
  const answers = answersFor(situation);
  await page.setViewportSize({ height: 740, width });
  await setBrowserFont(page, font);
  await fixSaleDetailClock(page);
  await serveHealth(page);
  await page.route("**/api/auth/get-session", (route) =>
    route.fulfill(answer({ session: { id: "s" }, user: { id: "u" } }))
  );
  await page.route("**/rpc/**", (route) => {
    const procedure = new URL(route.request().url()).pathname.replace(
      "/rpc/",
      ""
    );
    if (procedure === "organization/listMine") {
      return route.fulfill(
        answer({ json: { organizations: [ORGANIZATION] }, meta: [] })
      );
    }
    const found = answers[procedure];
    return found === undefined
      ? route.abort("internetdisconnected")
      : route.fulfill(answer({ json: found, meta: [] }));
  });
  await page.goto(`/sales/detail?saleId=${DETAIL_SALE_ID}`);
  const timeline = page.getByRole("region", { name: "Linha do tempo" });
  await expect(timeline.getByRole("listitem")).toHaveCount(2);
  await expect(page.getByRole("button", { name: "Ações" })).toBeVisible();
  expect(
    await page.evaluate(
      () => getComputedStyle(document.documentElement).fontSize
    )
  ).toBe(`${font}px`);
  await page.evaluate(() => document.fonts.ready);
  return timeline;
}

/** The box of the text of an element, how many lines it is painted on and which of its words are on more than one. */
function textLines(element: Locator) {
  return element.evaluate((node) => {
    const text = node.firstChild as Text;
    const range = document.createRange();
    const linesOf = (start: number, end: number) => {
      range.setStart(text, start);
      range.setEnd(text, end);
      return new Set(
        [...range.getClientRects()].map((rect) => Math.round(rect.top))
      ).size;
    };
    const broken = [...text.data.matchAll(/\S+/g)]
      .filter((word) => linesOf(word.index, word.index + word[0].length) > 1)
      .map((word) => word[0]);
    const lines = linesOf(0, text.data.length);
    const { bottom, left, right, top } = range.getBoundingClientRect();
    return { bottom, broken, left, lines, right, top };
  });
}

const boxOf = async (element: Locator) => {
  const box = await element.boundingBox();
  if (box === null) {
    throw new Error("the element is not drawn");
  }
  return box;
};

async function titleLine(page: Page) {
  const title = page.getByRole("heading", { level: 1, name: TITLE });
  const actions = page.getByRole("button", { name: "Ações" });
  return {
    actions: await boxOf(actions),
    line: await boxOf(page.locator("[data-title-line]")),
    title: await textLines(title),
  };
}

function events(timeline: Locator, names: readonly string[]) {
  const items = timeline.getByRole("listitem");
  return Promise.all(
    names.map(async (name, index) => {
      const item = items.nth(index);
      return {
        name: await textLines(item.getByText(name, { exact: true })),
        time: await textLines(item.locator("time")),
      };
    })
  );
}

const pageWidth = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth);

for (const situation of ["returned", "cancelled"] as const) {
  test(`a 320 px com letra de 20 px, ${situation}: o título não parte palavra e "Ações" desce para a direita`, async ({
    page,
  }) => {
    await openDetail(page, { font: 20, situation, width: 320 });
    const { actions, line, title } = await titleLine(page);
    expect(title.broken).toEqual([]);
    expect(title.lines).toBeLessThanOrEqual(2);
    expect(actions.y).toBeGreaterThanOrEqual(title.bottom);
    expect(
      Math.abs(actions.x + actions.width - (line.x + line.width))
    ).toBeLessThanOrEqual(1);
    expect(await pageWidth(page)).toBe(320);

    await page.getByRole("link", { name: "Voltar para o histórico" }).focus();
    await page.keyboard.press("Tab");
    await expect(
      page.getByRole("button", { name: `Sobre ${TITLE}` })
    ).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Ações" })).toBeFocused();

    // the same button where it stands beside the title: going under it changes its place, not its size
    await page.setViewportSize({ height: 740, width: 640 });
    const beside = await titleLine(page);
    expect(beside.actions.y).toBeLessThan(beside.title.bottom);
    expect(actions.width).toBeCloseTo(beside.actions.width, 0);
    expect(actions.height).toBeCloseTo(beside.actions.height, 0);
  });
}

for (const situation of [
  "returned",
  "cancelled",
  "lateConfirmation",
] as const) {
  test(`a 320 px com letra de 20 px, ${situation}: os eventos e as datas saem inteiros`, async ({
    page,
  }) => {
    const names = EVENTS[situation];
    const timeline = await openDetail(page, {
      font: 20,
      situation,
      width: 320,
    });
    for (const { name, time } of await events(timeline, names)) {
      expect(name.broken).toEqual([]);
      expect(time.lines).toBe(1);
      // none of these names fits beside its time here: the time is under the name, starting where the name starts
      expect(time.top).toBeGreaterThanOrEqual(name.bottom);
      expect(Math.abs(time.left - name.left)).toBeLessThanOrEqual(1);
    }
    expect(await pageWidth(page)).toBe(320);
  });
}

/** The lines of the title and of "Confirmada no Polaris" where everything fits side by side, as before the wrap rules. */
const FITS = [
  { font: 16, lateLines: 2, titleLines: 2, width: 320 },
  { font: 16, lateLines: 1, titleLines: 2, width: 360 },
  { font: 16, lateLines: 2, titleLines: 1, width: 1280 },
] as const;

for (const { font, lateLines, titleLines, width } of FITS) {
  for (const situation of [
    "returned",
    "cancelled",
    "lateConfirmation",
  ] as const) {
    test(`a ${width} px com letra de ${font} px, ${situation}: "Ações" ao lado do título e a data ao lado do evento`, async ({
      page,
    }) => {
      const timeline = await openDetail(page, { font, situation, width });
      const { actions, line, title } = await titleLine(page);
      expect(title.broken).toEqual([]);
      expect(title.lines).toBe(titleLines);
      expect(actions.y).toBeLessThan(title.bottom);
      expect(actions.x).toBeGreaterThanOrEqual(title.right);
      expect(
        Math.abs(actions.x + actions.width - (line.x + line.width))
      ).toBeLessThanOrEqual(1);
      const item = await boxOf(timeline.getByRole("listitem").first());
      const names = EVENTS[situation];
      const found = await events(timeline, names);
      for (const [index, { name, time }] of found.entries()) {
        expect(name.broken).toEqual([]);
        expect(name.lines).toBe(
          names[index] === "Confirmada no Polaris" ? lateLines : 1
        );
        expect(time.top).toBeLessThan(name.bottom);
        expect(time.left).toBeGreaterThanOrEqual(name.right);
        expect(
          Math.abs(time.right - (item.x + item.width))
        ).toBeLessThanOrEqual(1);
      }
      expect(await pageWidth(page)).toBe(width);
    });
  }
}

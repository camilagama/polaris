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
 * "Produto · Variante" in the receipt of the sale and in the returns made: the variant goes whole to the next line, the
 * dot opening it; and the card of a cancelled sale gives its sentences the whole width. On the real routes with the
 * API answered here.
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
const PRODUCT = "Camiseta básica de algodão";
const VARIANT = "Azul-marinho / M";
const SHIRT = `${PRODUCT} · ${VARIANT}`;
const PHONES = "Fone de ouvido sem fio com estojo carregador";
const EARBUDS = `${PHONES} · Preto`;
const WIDE =
  "Tênis · Verde-água com detalhes em coral e solado caramelo / 42 brasileiro";
const UNBROKEN = `Caixa · ${"ABCD1234".repeat(8)}`;
const COUNTS = "1 devolvida, 1 voltou ao estoque";
const NOTE =
  "A cliente pediu o cancelamento porque a entrega não chegaria antes da viagem marcada.";
const NAME_OPTION = /Camiseta básica de algodão/;

interface Line {
  chargedUnitPrice: string;
  productLabel: string;
}

interface DetailRead {
  cancellation: { reasonNote: string | null } | null;
  returns: { items: { restockedQuantity: number }[] }[];
  sale: { items: Line[] };
}

function answersFor(situation: "cancelled" | "returned", labels: string[]) {
  const answers = saleDetailAnswers({
    situation: situation === "cancelled" ? "cancelled" : undefined,
    withReturn: situation === "returned",
  });
  const read = structuredClone(answers["sale/get"]) as DetailRead;
  read.sale.items.forEach((line, index) => {
    line.productLabel = labels[index] ?? line.productLabel;
  });
  for (const line of read.returns[0]?.items ?? []) {
    line.restockedQuantity = 1;
  }
  if (read.cancellation) {
    read.cancellation.reasonNote = NOTE;
  }
  return { ...answers, "sale/get": read };
}

const answer = (json: unknown) => ({
  body: JSON.stringify(json),
  contentType: "application/json",
  headers: { ...WORKER_MARK },
});

async function serve(
  page: Page,
  answers: Readonly<Record<string, unknown>>,
  { font, width }: { font: number; width: number }
) {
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
}

async function ready(page: Page, font: number) {
  expect(
    await page.evaluate(
      () => getComputedStyle(document.documentElement).fontSize
    )
  ).toBe(`${font}px`);
  await page.evaluate(() => document.fonts.ready);
}

async function openDetail(
  page: Page,
  {
    font,
    labels = [SHIRT, EARBUDS],
    situation = "returned",
    width,
  }: {
    font: number;
    labels?: string[];
    situation?: "cancelled" | "returned";
    width: number;
  }
) {
  await serve(page, answersFor(situation, labels), { font, width });
  await page.goto(`/sales/detail?saleId=${DETAIL_SALE_ID}`);
  await expect(page.getByRole("button", { name: "Ações" })).toBeVisible();
  await ready(page, font);
}

/** Sells one unit on the real sale screen and stops at the panel "Venda registrada". */
async function openRegistered(
  page: Page,
  { font, width }: { font: number; width: number }
) {
  const read = answersFor("returned", [SHIRT, EARBUDS])[
    "sale/get"
  ] as DetailRead;
  const entry = {
    coverAssetId: null,
    isDefaultVariant: false,
    listPrice: read.sale.items[0]?.chargedUnitPrice,
    movingAverageCost: "22.500000",
    productId: "0199c2d0-0000-7000-8000-000000000021",
    productName: PRODUCT,
    productStatus: "active",
    quantity: 7,
    sku: "CAM-AZM-M",
    updatedAt: "",
    values: [{ optionName: "color", optionValueName: VARIANT }],
    variantId: "0199c2d0-0000-7000-8000-000000000041",
    version: 1,
  };
  await serve(
    page,
    {
      "inventory/listBalances": { entries: [entry], nextCursor: null },
      "paymentProfile/list": { profiles: [] },
      "sale/confirm": { ...read.sale, replayed: false },
    },
    { font, width }
  );
  await page.goto("/sales");
  await page.getByLabel("Produto ou variante").fill("camiseta");
  await page.getByRole("option", { name: NAME_OPTION }).click();
  await page.getByRole("radio", { name: "Pix" }).click();
  await page.getByRole("button", { name: "Confirmar venda" }).click();
  await expect(page.getByText("Venda registrada.")).toBeVisible();
  await ready(page, font);
}

/** The text of an element as painted, one string per line. */
function paintedLines(element: Locator) {
  return element.evaluate((node) => {
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    const lines: { text: string; top: number }[] = [];
    for (let text = walker.nextNode(); text; text = walker.nextNode()) {
      const { data } = text as Text;
      for (let index = 0; index < data.length; index += 1) {
        range.setStart(text, index);
        range.setEnd(text, index + 1);
        const [rect] = range.getClientRects();
        const last = lines.at(-1);
        if (rect && (!last || rect.top > last.top + rect.height / 2)) {
          lines.push({ text: data[index] ?? "", top: rect.top });
        } else if (last) {
          last.text += data[index];
        }
      }
    }
    return lines.map((line) => line.text.trim());
  });
}

const items = (page: Page) =>
  page.getByRole("region", { name: "Itens" }).getByRole("listitem");

const nameOf = (page: Page, index: number) =>
  items(page).nth(index).locator("span").first();

const returnLine = (page: Page) =>
  page
    .getByRole("region", { name: "Devoluções" })
    .getByRole("listitem")
    .filter({ hasText: COUNTS })
    .last();

const pageWidth = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth);

/** How far the text of an element goes past each side of the card it is in; zero or less is inside. */
function overflowOfCard(element: Locator) {
  return element.evaluate((node) => {
    const card = node.closest("[data-slot=card], [data-slot=card-frame]");
    const range = document.createRange();
    range.selectNodeContents(node);
    const text = range.getBoundingClientRect();
    const box = (card as Element).getBoundingClientRect();
    return Math.max(box.left - text.left, text.right - box.right);
  });
}

const BAD_END = /[·/]$/;
const BAD_START = /^\//;

function expectWholeVariant(lines: string[], variant: string) {
  expect(lines.filter((line) => line.includes(`· ${variant}`))).toHaveLength(1);
  expect(lines.filter((line) => BAD_END.test(line))).toEqual([]);
  expect(lines.filter((line) => BAD_START.test(line))).toEqual([]);
}

for (const screen of ["Detalhe", "Venda registrada"] as const) {
  test(`a 360 px, ${screen}: a variante desce inteira, com o ponto na frente`, async ({
    page,
  }) => {
    const open = screen === "Detalhe" ? openDetail : openRegistered;
    await open(page, { font: 16, width: 360 });

    expect(await paintedLines(nameOf(page, 0))).toEqual([
      PRODUCT,
      `· ${VARIANT}`,
    ]);
    expect(await paintedLines(nameOf(page, 1))).toEqual([PHONES, "· Preto"]);
    await expect(nameOf(page, 0)).toHaveText(SHIRT, { useInnerText: true });
    await expect(nameOf(page, 1)).toHaveText(EARBUDS, { useInnerText: true });
  });
}

test("a 320 px com letra de 20 px: sem rolagem lateral e nenhum nome fora do cartão", async ({
  page,
}) => {
  await openDetail(page, { font: 20, labels: [SHIRT, WIDE], width: 320 });

  const names = await Promise.all(
    [0, 1].map((index) => overflowOfCard(nameOf(page, index)))
  );
  expect(Math.max(...names)).toBeLessThanOrEqual(0);
  // a variant wider than the whole line wraps, still opened by the dot
  const wide = await paintedLines(nameOf(page, 1));
  expect(wide.length).toBeGreaterThan(2);
  expect(wide[1]?.startsWith("· ")).toBe(true);
  expect(wide.filter((line) => line.endsWith("·"))).toEqual([]);
  expect(await overflowOfCard(returnLine(page))).toBeLessThanOrEqual(0);
  expect(await pageWidth(page)).toBe(320);
});

for (const [kind, label] of [
  ["variante mais larga que a linha", WIDE],
  ["variante sem espaço nenhum", UNBROKEN],
] as const) {
  test(`a 320 px com letra de 20 px, devolução com ${kind}: nada sai do cartão`, async ({
    page,
  }) => {
    await openDetail(page, { font: 20, labels: [label, EARBUDS], width: 320 });

    const line = returnLine(page);
    await expect(line).toHaveText(`${label}: ${COUNTS}`, {
      useInnerText: true,
    });
    expect(await overflowOfCard(line)).toBeLessThanOrEqual(0);
    expect(await pageWidth(page)).toBe(320);
  });
}

for (const { font, width } of [
  { font: 16, width: 320 },
  { font: 20, width: 320 },
  { font: 16, width: 360 },
  { font: 16, width: 1280 },
]) {
  test(`a ${width} px com letra de ${font} px, devolução: a variante fica em uma linha só`, async ({
    page,
  }) => {
    await openDetail(page, { font, width });

    const line = returnLine(page);
    const painted = await paintedLines(line);
    expectWholeVariant(painted, VARIANT);
    for (const count of ["1 devolvida,", "1 voltou ao estoque"]) {
      expect(painted.filter((each) => each.includes(count))).toHaveLength(1);
    }
    await expect(line).toHaveText(`${SHIRT}: ${COUNTS}`, {
      useInnerText: true,
    });
    expect(await overflowOfCard(line)).toBeLessThanOrEqual(0);
    expect(await pageWidth(page)).toBe(width);
  });
}

for (const width of [760, 1280]) {
  test(`a ${width} px o nome do item fica em uma linha`, async ({ page }) => {
    await openDetail(page, { font: 16, width });

    expect(await paintedLines(nameOf(page, 0))).toEqual([SHIRT]);
  });
}

const boxOf = async (element: Locator) => {
  const box = await element.boundingBox();
  if (box === null) {
    throw new Error("the element is not drawn");
  }
  return box;
};

async function cancellationRows(page: Page) {
  const list = page
    .getByRole("note", { name: "Venda cancelada" })
    .locator("dl");
  const row = (label: string) =>
    list.locator("> div").filter({
      has: page.getByRole("term").filter({ hasText: label }),
    });
  return {
    list: await boxOf(list),
    note: await boxOf(row("Observação")),
    reason: await boxOf(row("Motivo")),
    stock: await boxOf(row("Estoque")),
    when: await boxOf(row("Cancelada em")),
  };
}

for (const width of [760, 1280]) {
  test(`a ${width} px, venda cancelada: "Observação" e "Estoque" usam a largura do cartão`, async ({
    page,
  }) => {
    await openDetail(page, { font: 16, situation: "cancelled", width });

    const { list, note, reason, stock, when } = await cancellationRows(page);
    expect(when.y).toBe(reason.y);
    expect(reason.x).toBeGreaterThan(when.x);
    expect(note.width).toBeCloseTo(list.width, 0);
    expect(stock.width).toBeCloseTo(list.width, 0);
    expect(stock.y).toBeGreaterThan(note.y);
  });
}

test("a 360 px, venda cancelada: uma coluna só, como antes", async ({
  page,
}) => {
  await openDetail(page, { font: 16, situation: "cancelled", width: 360 });

  const { list, note, reason, stock, when } = await cancellationRows(page);
  for (const row of [when, reason, note, stock]) {
    expect(row.width).toBeCloseTo(list.width, 0);
  }
  expect(reason.y).toBeGreaterThan(when.y);
});

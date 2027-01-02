/// <reference lib="dom" />
import type { Page } from "@playwright/test";
import { expect } from "@playwright/test";
import {
  assertNoPageScroll,
  assertNothingClipped,
  expectReflowFont,
  openReflowViewport,
  reflowTest,
  skipOutsideChromium,
} from "./reflow";
import { serveLabWorker, WORKER_MARK } from "./worker-mark";

/**
 * The notice after saving a recurring expense that launched several at once, at 320 px with the browser font at 16 and
 * 20 px (`./reflow`): the number and "despesas" are read on the same line, and nothing is cut.
 */
skipOutsideChromium();

const ORGANIZATION = "0199c2d0-0000-7000-8000-00000000a001";
const NOW = "2026-10-14T12:00:00.000Z";
const TODAY = "2026-10-14";
const CATEGORY_ID = "0199c2d0-0000-7000-8000-000000000001";
const RULE_ID = "0199c2d0-0000-7000-8000-000000000002";
const NUMBER_THEN_WORD = /([\d.]+)\s(despesas)/;

const answer = (json: unknown) => ({
  body: JSON.stringify({ json, meta: [] }),
  contentType: "application/json",
  headers: { ...WORKER_MARK },
});

const CATEGORY = {
  archivedAt: null,
  createdAt: NOW,
  groupKey: "operational",
  id: CATEGORY_ID,
  name: "Aluguel",
  organizationId: ORGANIZATION,
  status: "active",
  systemKey: null,
  updatedAt: NOW,
  version: 1,
};

const ruleWith = (generatedCount: number) => ({
  amount: "1200.00",
  archivedAt: null,
  categoryGroup: "operational",
  categoryId: CATEGORY_ID,
  categoryName: "Aluguel",
  createdAt: NOW,
  description: "Assinatura do sistema",
  endsOn: null,
  frequency: "monthly",
  generatedCount,
  id: RULE_ID,
  nextOccurrenceOn: "2026-11-14",
  organizationId: ORGANIZATION,
  payee: null,
  startsOn: TODAY,
  status: "active",
  updatedAt: NOW,
  version: 1,
});

/** Saves a recurring expense over a server that answers it launched `generatedCount` expenses. */
async function saveRule(page: Page, generatedCount: number) {
  const rules: ReturnType<typeof ruleWith>[] = [];
  await page.clock.setFixedTime(new Date(NOW));
  await serveLabWorker(page);
  await page.route("**/rpc/**", (route) => {
    const procedure = new URL(route.request().url()).pathname.replace(
      "/rpc/",
      ""
    );
    switch (procedure) {
      case "expense/listCategories":
        return route.fulfill(answer({ categories: [CATEGORY] }));
      case "expense/list":
        return route.fulfill(
          answer({ count: 0, expenses: [], nextCursor: null, total: "0.00" })
        );
      case "expense/listRules":
        return route.fulfill(answer({ rules }));
      case "expense/createRule": {
        const created = ruleWith(generatedCount);
        rules.push(created);
        return route.fulfill(answer(created));
      }
      default:
        return route.fallback();
    }
  });
  await page.goto("/offline-screens-lab?screen=expenses");
  await page.getByLabel("Usuário").fill(`user-${crypto.randomUUID()}`);
  await page.getByRole("button", { exact: true, name: "Iniciar" }).click();
  await page.getByRole("tab", { name: "Recorrentes" }).click();
  await page
    .getByRole("button", { name: "Nova despesa recorrente" })
    .click({ timeout: 20_000 });
  const form = page.getByRole("dialog", { name: "Nova despesa recorrente" });
  await form
    .getByLabel("Valor de cada ocorrência", { exact: true })
    .fill("1.200");
  await form.getByRole("combobox", { exact: true, name: "Categoria" }).click();
  await page.getByRole("option", { exact: true, name: "Aluguel" }).click();
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await form.getByLabel("Descrição").fill("Assinatura do sistema");
  await form.getByRole("button", { name: "Criar despesa recorrente" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

/** The top of the line of the number and of the line of "despesas", as drawn. */
async function lineTops(page: Page) {
  const notice = page.getByText("despesas lançadas.");
  await expect(notice).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  return await notice.evaluate((element, source) => {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent ?? "";
      const found = new RegExp(source).exec(text);
      if (found) {
        const topOf = (start: number, length: number) => {
          const range = document.createRange();
          range.setStart(node, start);
          range.setEnd(node, start + length);
          return Math.round(range.getBoundingClientRect().top);
        };
        const [, number = "", word = ""] = found;
        return {
          number: topOf(found.index, number.length),
          word: topOf(text.indexOf(word, found.index), word.length),
        };
      }
    }
    return null;
  }, NUMBER_THEN_WORD.source);
}

for (const fontPixels of [16, 20]) {
  for (const generatedCount of [12, 1409]) {
    reflowTest(
      `o aviso de ${generatedCount} despesas lançadas, a 320 px com letra de ${fontPixels} px, não separa o número de "despesas"`,
      async ({ page, pointer }) => {
        // on the Pixel 5 project the plain case is a finger already
        await openReflowViewport(page, {
          fontPixels,
          pointer: pointer === "coarse" ? pointer : undefined,
        });
        await saveRule(page, generatedCount);
        await expectReflowFont(page, fontPixels);

        const tops = await lineTops(page);
        expect(tops, "o número antes de despesas").not.toBeNull();
        expect(tops?.word).toBe(tops?.number);
        await assertNothingClipped(page.getByRole("tabpanel"), {
          allowScroll: ['[role="tablist"]'],
        });
        await assertNoPageScroll(page);
      }
    );
  }
}

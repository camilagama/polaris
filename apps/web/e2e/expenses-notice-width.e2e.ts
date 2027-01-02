import type { Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { serveLabWorker, WORKER_MARK } from "./worker-mark";

test.skip(
  ({ browserName }) => browserName !== "chromium",
  "the widths are measured in Chromium"
);

const FRAME_MAX = 896;
const SUBPIXEL = 1;
const ORGANIZATION = "0199c2d0-0000-7000-8000-00000000a001";
const NOW = "2026-10-14T12:00:00.000Z";
const uuid = (n: number) =>
  `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;

const CATEGORY = {
  archivedAt: null,
  createdAt: NOW,
  groupKey: "operational",
  id: uuid(1),
  name: "Aluguel",
  organizationId: ORGANIZATION,
  status: "active",
  systemKey: null,
  updatedAt: NOW,
  version: 1,
};

const EXPENSE = {
  amount: "800.00",
  categoryGroup: CATEGORY.groupKey,
  categoryId: CATEGORY.id,
  categoryName: CATEGORY.name,
  competenceOn: "2026-10-01",
  createdAt: NOW,
  description: "Aluguel da sala",
  id: uuid(900),
  organizationId: ORGANIZATION,
  payee: null,
  recurringRuleId: null,
  saleId: null,
  status: "active",
  updatedAt: NOW,
  version: 1,
  voidedAt: null,
};

const answer = (json: unknown) => ({
  body: JSON.stringify({ json, meta: [] }),
  contentType: "application/json",
  headers: { ...WORKER_MARK },
});

type VoidAnswer = "done" | "refused";

async function voidExpense(page: Page, width: number, voidAnswer: VoidAnswer) {
  let voided = false;
  await page.setViewportSize({ height: 800, width });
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
          answer({
            count: voided ? 0 : 1,
            expenses: voided ? [] : [EXPENSE],
            nextCursor: null,
            total: voided ? "0.00" : EXPENSE.amount,
          })
        );
      case "expense/void":
        if (voidAnswer === "refused") {
          return route.fulfill({
            ...answer({
              code: "CONFLICT",
              data: {},
              defined: false,
              message: "Conflict",
              status: 409,
            }),
            status: 409,
          });
        }
        voided = true;
        return route.fulfill(
          answer({
            changed: true,
            expense: {
              ...EXPENSE,
              status: "voided",
              version: 2,
              voidedAt: NOW,
            },
          })
        );
      default:
        return route.fulfill({
          ...answer({ code: "NOT_FOUND" }),
          status: 404,
        });
    }
  });
  await page.goto("/offline-screens-lab?screen=expenses");
  await page.getByLabel("Usuário").fill(`user-${crypto.randomUUID()}`);
  await page.getByRole("button", { exact: true, name: "Iniciar" }).click();
  await page
    .getByRole("button", { name: `Mais ações para ${EXPENSE.description}` })
    .click({ timeout: 20_000 });
  await page
    .getByRole("menuitem", { name: `Anular despesa ${EXPENSE.description}` })
    .click();
}

const noticeOf = (page: Page, voidAnswer: VoidAnswer) =>
  page
    .getByRole("tabpanel", { name: "Lançamentos" })
    .getByRole(voidAnswer === "done" ? "status" : "alert")
    .filter({ hasText: voidAnswer === "done" ? "anulada" : "despesa" });

const listFrame = (page: Page) =>
  page
    .locator("[data-list-block]")
    .filter({ has: page.locator("#expense-list-title") });

async function boxOf(target: Locator) {
  const box = await target.boundingBox();
  expect(box, "the element is laid out").not.toBeNull();
  const { width, x } = box as { width: number; x: number };
  return { right: x + width, width, x };
}

const NOTICES = [
  ["done", "de sucesso, com “Desfazer”,"],
  ["refused", "de erro"],
] as const;

for (const [voidAnswer, which] of NOTICES) {
  test(`a 1280 px o aviso ${which} termina na borda da lista`, async ({
    page,
  }) => {
    await voidExpense(page, 1280, voidAnswer);
    const notice = noticeOf(page, voidAnswer);
    await expect(notice).toBeVisible();

    const list = await boxOf(listFrame(page));
    const own = await boxOf(notice);
    expect(list.width).toBeGreaterThan(FRAME_MAX - SUBPIXEL);
    expect(Math.abs(own.right - list.right)).toBeLessThanOrEqual(SUBPIXEL);
    expect(Math.abs(own.x - list.x)).toBeLessThanOrEqual(SUBPIXEL);
  });

  for (const width of [760, 360, 320] as const) {
    test(`a ${width} px o aviso ${which} enche o painel`, async ({ page }) => {
      await voidExpense(page, width, voidAnswer);
      const notice = noticeOf(page, voidAnswer);
      await expect(notice).toBeVisible();

      const panel = await boxOf(
        page.getByRole("tabpanel", { name: "Lançamentos" })
      );
      const own = await boxOf(notice);
      expect(panel.width).toBeLessThan(FRAME_MAX);
      expect(Math.abs(own.x - panel.x)).toBeLessThanOrEqual(SUBPIXEL);
      expect(Math.abs(own.width - panel.width)).toBeLessThanOrEqual(SUBPIXEL);
    });
  }
}

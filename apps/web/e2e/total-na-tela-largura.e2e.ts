/// <reference lib="dom" />
import type { Page, Route } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { serveLabWorker, WORKER_MARK } from "./worker-mark";

/**
 * The foot "Total na tela" of the sales history and of Despesas, with a page pending ("há mais", in the foot of Despesas and in the header of the history list), from 360 to 760 px:
 * the box of the foot stays inside the box of the list, the list gets no horizontal scroll, and the count and the
 * total end inside the foot's own content box: the padding on the right that lines the total up under the figures of
 * the rows is not a place the text may spill into.
 */
const NOW = "2026-10-14T12:00:00.000Z";
const TODAY = "2026-10-14";
const WIDTHS = [360, 480, 520, 560, 600, 760] as const;
const SLACK = 0.5;
const ORGANIZATION = "0199c2d0-0000-7000-8000-00000000a001";
const uuid = (n: number) =>
  `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;

const answer = (json: unknown) => ({
  body: JSON.stringify({ json, meta: [] }),
  contentType: "application/json",
  headers: { ...WORKER_MARK },
});

const sale = (n: number) => ({
  cancelledAt: null,
  confirmedAt: "2026-10-14T12:00:01.000Z",
  customerId: null,
  customerName: null,
  hasReturns: false,
  id: uuid(1000 + n),
  itemCount: 2,
  occurredAt: "2026-10-14T12:00:00.000Z",
  occurredOn: TODAY,
  paymentMethod: "pix",
  status: "confirmed",
  totalDue: "1454.41",
});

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

const expense = (n: number) => ({
  amount: "1454.41",
  categoryGroup: "operational",
  categoryId: CATEGORY.id,
  categoryName: CATEGORY.name,
  competenceOn: TODAY,
  createdAt: NOW,
  description: `Despesa ${n}`,
  id: uuid(500 + n),
  organizationId: ORGANIZATION,
  payee: null,
  recurringRuleId: null,
  saleId: null,
  status: "active",
  updatedAt: NOW,
  version: 1,
  voidedAt: null,
});

async function login(page: Page, screen: string, heading: string) {
  await page.goto(`/offline-screens-lab?screen=${screen}`);
  await page.getByLabel("Usuário").fill(`user-${crypto.randomUUID()}`);
  await page.getByRole("button", { exact: true, name: "Iniciar" }).click();
  await expect(
    page.getByRole("heading", { exact: true, name: heading })
  ).toBeVisible({ timeout: 20_000 });
  await expect(page.locator("[data-list-total]")).toBeVisible();
}

async function openHistory(page: Page) {
  await page.clock.setFixedTime(new Date(NOW));
  await page.route("**/rpc/sale/list", (route: Route) =>
    route.fulfill(
      answer({
        hasMore: true,
        sales: Array.from({ length: 50 }, (_, index) => sale(index + 1)),
      })
    )
  );
  await serveLabWorker(page);
  await login(page, "history", "Histórico de vendas");
}

async function openExpenses(page: Page) {
  const rows = Array.from({ length: 50 }, (_, index) => expense(index + 1));
  await page.clock.setFixedTime(new Date(NOW));
  await serveLabWorker(page);
  await page.route("**/rpc/**", (route: Route) => {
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
            count: 120,
            expenses: rows,
            nextCursor: "more",
            total: "174529.20",
          })
        );
      case "expense/listRules":
        return route.fulfill(answer({ rules: [] }));
      default:
        return route.fulfill({
          ...answer({ code: "NOT_FOUND" }),
          status: 404,
        });
    }
  });
  await login(page, "expenses", "Despesas");
}

const SCREENS = [
  {
    heading: "Histórico de vendas",
    open: openHistory,
    pendingNote: (page: Page) => page.locator("[data-list-count]"),
  },
  {
    heading: "Despesas",
    open: openExpenses,
    pendingNote: (page: Page) => page.locator("[data-list-total]"),
  },
] as const;

for (const screen of SCREENS) {
  for (const width of WIDTHS) {
    test(`o rodapé Total na tela de ${screen.heading}, a ${width} px, fica dentro da caixa da lista e sem rolagem horizontal`, async ({
      page,
    }) => {
      await page.setViewportSize({ height: 800, width });
      await screen.open(page);
      const footer = page.locator("[data-list-total]");
      await expect(screen.pendingNote(page)).toContainText("há mais");

      const measure = await footer.evaluate((node) => {
        const edges = (element: Element) => {
          const box = element.getBoundingClientRect();
          return { left: box.left, right: box.right };
        };
        const panel = node.closest("[data-list-block]");
        const scroller = node.closest("[data-list-block-scroll]");
        if (panel === null || scroller === null) {
          throw new Error("o rodapé está fora da lista");
        }
        const inner = [...node.querySelectorAll("*")]
          .filter((child) => child.getClientRects().length > 0)
          .map((child) => edges(child).right);
        const count = node.querySelector("p:nth-of-type(2)");
        const value = node.querySelector(".tabular-nums");
        if (count === null || value === null) {
          throw new Error("o rodapé não tem a contagem ou o total");
        }
        return {
          contentRight:
            node.getBoundingClientRect().right -
            Number.parseFloat(getComputedStyle(node).paddingRight),
          countTop: count.getBoundingClientRect().top,
          footer: edges(node),
          innerRight: Math.max(...inner),
          pageOverflow:
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth,
          panel: edges(panel),
          valueRight: edges(value).right,
          valueTop: value.getBoundingClientRect().top,
          scrollerOverflow: scroller.scrollWidth - scroller.clientWidth,
        };
      });
      expect(measure.footer.right).toBeLessThanOrEqual(
        measure.panel.right + SLACK
      );
      expect(measure.footer.left).toBeGreaterThanOrEqual(
        measure.panel.left - SLACK
      );
      expect(measure.innerRight).toBeLessThanOrEqual(
        measure.contentRight + SLACK
      );
      if (measure.valueTop > measure.countTop + SLACK) {
        expect(
          Math.abs(measure.valueRight - measure.contentRight)
        ).toBeLessThanOrEqual(SLACK);
      }
      expect(measure.scrollerOverflow).toBeLessThanOrEqual(SLACK);
      expect(measure.pageOverflow).toBeLessThanOrEqual(SLACK);
    });
  }
}

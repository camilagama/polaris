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
import { expectSamePlaces, placesOf } from "./same-place";
import { serveHealth, WORKER_MARK } from "./worker-mark";

/**
 * Clientes and Produtos without a connection: the reason under "Importar planilha" is as wide as the button, so from
 * 760 px, where the buttons share the line with the title, neither the title nor the button that creates moves. With a
 * finger the title is shorter than the buttons, and it is centered on them.
 */
const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const NOW = new Date("2026-10-14T12:00:00-03:00");
const REASON = "Importar planilha precisa de conexão.";
const SCREENS = [
  {
    create: "Novo cliente",
    empty: "Nenhum cliente ainda.",
    path: "/customers",
    title: "Clientes",
  },
  {
    create: "Novo produto",
    empty: "Nenhum produto ainda.",
    path: "/products",
    title: "Produtos",
  },
] as const;
type Screen = (typeof SCREENS)[number];

const rpc = (json: unknown) => ({
  body: JSON.stringify({ json, meta: [] }),
  contentType: "application/json",
  headers: { ...WORKER_MARK },
});

const importButton = (page: Page) =>
  page.getByRole("button", { exact: true, name: "Importar planilha" });

async function openScreen(page: Page, screen: Screen) {
  await page.clock.setFixedTime(NOW);
  await serveHealth(page);
  await page.route("**/api/auth/get-session", (route) =>
    route.fulfill({
      body: JSON.stringify({ session: { id: "s" }, user: { id: "u" } }),
      contentType: "application/json",
      headers: { ...WORKER_MARK },
    })
  );
  const answers: Record<string, unknown> = {
    "category/list": { categories: [] },
    "customer/list": { customers: [] },
    "organization/listMine": { organizations: [ORGANIZATION] },
    "product/list": { products: [] },
  };
  await page.route("**/rpc/**", (route) => {
    const procedure = new URL(route.request().url()).pathname.replace(
      "/rpc/",
      ""
    );
    const found = answers[procedure];
    return found === undefined
      ? route.abort("internetdisconnected")
      : route.fulfill(rpc(found));
  });
  await page.goto(screen.path);
  await expect(importButton(page)).toBeVisible();
  await expect(page.getByText(screen.empty)).toBeVisible();
}

async function goOffline(page: Page) {
  await page.context().setOffline(true);
  await expect(page.getByText(REASON, { exact: true })).toBeVisible();
  await expect(importButton(page)).toHaveAccessibleDescription(REASON);
}

const partsOf = (page: Page, screen: Screen) => ({
  "o botão de criar": page.getByRole("button", {
    exact: true,
    name: screen.create,
  }),
  "o botão de importar": importButton(page),
  "o título": page.getByRole("heading", {
    exact: true,
    level: 1,
    name: screen.title,
  }),
});

/** The title and the button that creates share the middle of their row, with a mouse and with a finger. */
async function expectTitleCentered(page: Page, screen: Screen) {
  const parts = partsOf(page, screen);
  const [title, create] = await Promise.all(
    [parts["o título"], parts["o botão de criar"]].map((part) =>
      part.evaluate((element) => {
        const { bottom, top } = element.getBoundingClientRect();
        return (top + bottom) / 2;
      })
    )
  );
  expect(title, "o título no meio da fileira dos botões").toBeCloseTo(
    create ?? Number.NaN,
    0
  );
}

function measure(page: Page) {
  return page.evaluate((reasonText) => {
    const title = document.querySelector("h1");
    const button = [
      ...document.querySelectorAll("[data-title-actions] button"),
    ].find((item) => item.textContent?.trim() === "Importar planilha");
    const box = button?.parentElement;
    if (!(title && button && box)) {
      throw new Error("the title line is not on the screen");
    }
    const sizes = (item: Element) => {
      const { bottom, left, top, width } = item.getBoundingClientRect();
      return { bottom, left, top, width };
    };
    const reason = [...box.children].find(
      (item) => item.textContent === reasonText
    );
    const range = document.createRange();
    range.selectNodeContents(title);
    return {
      box: sizes(box),
      button: sizes(button),
      reason: reason
        ? {
            ...sizes(reason),
            clientWidth: reason.clientWidth,
            scrollWidth: reason.scrollWidth,
          }
        : null,
      titleLines: new Set(
        [...range.getClientRects()].map((rect) => Math.round(rect.top))
      ).size,
    };
  }, REASON);
}

for (const screen of SCREENS) {
  for (const width of [760, 1024, 1280]) {
    reflowTest(
      `${screen.title} a ${width} px sem conexão: a frase na largura do botão, o título e ${screen.create} no lugar`,
      async ({ page }) => {
        await page.setViewportSize({ height: 800, width });
        await openScreen(page, screen);
        await expectTitleCentered(page, screen);
        const online = await measure(page);
        const places = await placesOf(partsOf(page, screen));
        await goOffline(page);
        const offline = await measure(page);

        const { button, reason } = offline;
        expect(offline.box.width, "a caixa não alarga").toBeCloseTo(
          online.box.width,
          0
        );
        expect(button.width).toBeCloseTo(online.button.width, 0);
        expect(reason?.top ?? 0, "a frase sob o botão").toBeGreaterThanOrEqual(
          button.bottom
        );
        expect(reason?.left ?? 0).toBeCloseTo(button.left, 0);
        expect(reason?.width ?? 0).toBeCloseTo(button.width, 0);
        expect(reason?.scrollWidth ?? 1).toBeLessThanOrEqual(
          reason?.clientWidth ?? 0
        );
        expect(offline.titleLines, "o título não parte").toBe(1);
        expectSamePlaces(
          "sem conexão",
          places,
          await placesOf(partsOf(page, screen))
        );
        await assertNoPageScroll(page);
      }
    );
  }

  reflowTest(
    `${screen.title} a 360 px sem conexão não rola para o lado`,
    async ({ page }) => {
      await page.setViewportSize({ height: 740, width: 360 });
      await openScreen(page, screen);
      await goOffline(page);
      await assertNoPageScroll(page);
    }
  );
}

test.describe("a 320 px com letra de 20 px", () => {
  skipOutsideChromium();
  for (const screen of SCREENS) {
    reflowTest(
      `${screen.title} sem conexão: a frase na largura do botão, sem rolagem lateral`,
      async ({ page }) => {
        await openReflowViewport(page);
        await openScreen(page, screen);
        await expectReflowFont(page);
        await goOffline(page);
        const { button, reason } = await measure(page);
        expect(reason?.width ?? 0).toBeCloseTo(button.width, 0);
        await assertNoPageScroll(page);
      }
    );
  }
});

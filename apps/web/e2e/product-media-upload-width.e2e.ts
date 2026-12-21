/// <reference lib="dom" />
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { mediaListBody } from "./media-fixtures";
import { WORKER_MARK } from "./worker-mark";

/**
 * "Enviar imagem" is a dialog action: full width below 30 rem and at the right edge, as wide as its text, from there on.
 * The 30 rem of the media query counts the browser's default font size (initial size), not the `font-size` of the page,
 * so 480 px is the line only with the default letter, which this test does not change. 759 px is the last width
 * before the page rule at 760 px: the dialog must not follow it.
 */
const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const NOW = new Date("2026-10-14T12:00:00-03:00");
const STAMP = NOW.toISOString();
const id = (n: number) => `0199c2d0-0000-7000-8000-0000000000${n}`;
const HEIGHT = 800;
const EDGE_TOLERANCE = 1;
const TEXT_WIDE_FRACTION = 0.6;
const NARROW_WIDTH = 479;
const PANEL_MIN_FRACTION = 0.7;

const SHIRT = {
  archivedAt: null,
  categoryId: null,
  createdAt: STAMP,
  deletedAt: null,
  description: null,
  id: id(21),
  name: "Camiseta do teste",
  organizationId: ORGANIZATION.id,
  status: "active",
  updatedAt: STAMP,
  version: 1,
};

const VARIANTS = {
  configured: true,
  options: [],
  productVersion: 2,
  variants: [
    { id: id(31), isDefault: true, listPrice: null, sku: null, values: [] },
  ],
};

const json = (body: unknown) => ({
  body: JSON.stringify(body),
  contentType: "application/json",
  headers: { ...WORKER_MARK },
});

async function openImagesTab(page: Page) {
  await page.clock.setFixedTime(NOW);
  await page.route("**/api/auth/get-session", (route) =>
    route.fulfill(json({ session: { id: "s" }, user: { id: "u" } }))
  );
  await page.route("**/rpc/**", (route) => {
    const procedure = new URL(route.request().url()).pathname.replace(
      "/rpc/",
      ""
    );
    const answers: Record<string, unknown> = {
      "category/list": { categories: [] },
      "organization/listMine": { organizations: [ORGANIZATION] },
      "product/getVariants": VARIANTS,
      "product/list": { products: [SHIRT] },
    };
    return procedure in answers
      ? route.fulfill(json({ json: answers[procedure], meta: [] }))
      : route.abort("internetdisconnected");
  });
  await page.route("**/api/products/*/media**", (route) =>
    route.request().method() === "GET"
      ? route.fulfill({
          body: mediaListBody(0),
          contentType: "application/json",
          headers: { ...WORKER_MARK },
        })
      : route.abort("internetdisconnected")
  );
  await page.goto("/products");
  await page
    .getByRole("button", { name: "Mais ações para Camiseta do teste" })
    .click();
  await page.getByRole("menuitem", { name: "Imagens" }).click();
  await expect(
    page.getByRole("heading", { level: 3, name: "Imagens associadas" })
  ).toBeVisible();
}

interface Measure {
  box: { width: number; right: number };
  frame: { width: number; right: number };
}

async function measureUpload(page: Page): Promise<Measure> {
  const button = page.getByRole("button", { name: "Enviar imagem" });
  await expect(button).toHaveAttribute("aria-disabled", "true");
  const read = () =>
    button.evaluate((node) => {
      const own = node.getBoundingClientRect();
      const parent = (
        node.parentElement as HTMLElement
      ).getBoundingClientRect();
      return {
        box: { right: own.right, width: own.width },
        frame: { right: parent.right, width: parent.width },
      };
    });
  let last = await read();
  await expect
    .poll(async () => {
      const before = last;
      last = await read();
      return JSON.stringify(before) === JSON.stringify(last);
    })
    .toBe(true);
  return last;
}

test("a 479 px o botão ocupa a largura do painel que o contém", async ({
  page,
}) => {
  await page.setViewportSize({ height: HEIGHT, width: NARROW_WIDTH });
  await openImagesTab(page);
  const { box, frame } = await measureUpload(page);
  expect(Math.abs(box.width - frame.width)).toBeLessThanOrEqual(EDGE_TOLERANCE);
  expect(frame.width).toBeGreaterThan(NARROW_WIDTH * PANEL_MIN_FRACTION);
});

for (const width of [480, 600, 759, 1280]) {
  test(`a ${width} px o botão fica à direita, na largura do texto`, async ({
    page,
  }) => {
    await page.setViewportSize({ height: HEIGHT, width });
    await openImagesTab(page);
    const { box, frame } = await measureUpload(page);
    expect(box.width).toBeLessThanOrEqual(frame.width * TEXT_WIDE_FRACTION);
    expect(Math.abs(box.right - frame.right)).toBeLessThanOrEqual(
      EDGE_TOLERANCE
    );
  });
}

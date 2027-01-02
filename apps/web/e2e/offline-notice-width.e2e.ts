/// <reference lib="dom" />
import type { Locator, Page, Route } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { serveLabWorker, WORKER_MARK } from "./worker-mark";

/**
 * "Sem conexão." in Produtos, Clientes and Histórico is as wide as the list under it: on a wide window the lists stop
 * at 56 rem (the registry lists) and 48 rem (the history), and a notice that went on to the edge of the page was the
 * only piece out of the column. Below 48 rem of window neither limit applies, so the notice keeps the width of the
 * screen.
 */
const REGISTRY_PIXELS = 896;
const HISTORY_PIXELS = 768;
const WIDE = 1280;
const NARROW = [320, 360, 760] as const;
const HEIGHT = 900;
const NOW = "2026-10-14T12:00:00.000Z";

interface Screen {
  framePixels: number;
  heading: string;
  /** The first words of the body of the notice, which differ from screen to screen. */
  notice: string;
  /** Puts the screen without a connection, with a copy of its list on the device. */
  open: (page: Page) => Promise<void>;
  title: string;
}

async function startLab(page: Page, query: string, heading: string) {
  await serveLabWorker(page);
  await page.goto(`/offline-screens-lab?${query}`);
  await page.getByLabel("Usuário").fill(`user-${crypto.randomUUID()}`);
  await page.getByRole("button", { exact: true, name: "Iniciar" }).click();
  await expect(page.getByTestId("message")).toContainText(
    "Iniciar: ok (ready)",
    { timeout: 20_000 }
  );
  await expect(
    page.getByRole("heading", { exact: true, level: 1, name: heading })
  ).toBeVisible();
}

const SCREENS: readonly Screen[] = [
  {
    framePixels: REGISTRY_PIXELS,
    heading: "Produtos",
    notice: "Cadastrar funciona",
    open: async (page) => {
      await startLab(page, "screen=products&catalog=seeded", "Produtos");
      await expect(page.getByText("Calça jeans")).toBeVisible();
      await page.getByLabel("Rede disponível").uncheck();
    },
    title: "Produtos",
  },
  {
    framePixels: REGISTRY_PIXELS,
    heading: "Clientes",
    notice: "Cadastrar e editar funciona",
    open: async (page) => {
      await startLab(page, "screen=customers", "Clientes");
      await page.getByLabel("Rede disponível").uncheck();
      await page.getByRole("button", { name: "Novo cliente" }).click();
      await page.locator("#customer-name").fill("Ana Lima");
      await page.locator("#customer-phone").fill("11900000001");
      await page.getByRole("button", { name: "Cadastrar cliente" }).click();
      await expect(page.locator("[data-customer-id]")).toBeVisible();
    },
    title: "Clientes",
  },
  {
    framePixels: HISTORY_PIXELS,
    heading: "Histórico de vendas",
    notice: "Vendas recentes guardadas neste aparelho",
    open: async (page) => {
      await startLab(page, "screen=history", "Histórico de vendas");
      await page.getByLabel("Rede disponível").uncheck();
      await expect(
        page.getByRole("list", { name: "Vendas" }).getByRole("listitem")
      ).toHaveCount(3);
    },
    title: "Histórico",
  },
];

async function box(locator: Locator) {
  const found = await locator.boundingBox();
  if (!found) {
    throw new Error("the piece is not on the screen");
  }
  return { left: found.x, right: found.x + found.width, width: found.width };
}

const offlineNotice = (page: Page, body: string) =>
  page
    .locator('[data-slot="alert"]')
    .filter({ hasText: "Sem conexão." })
    .filter({ hasText: body });
const listFrame = (page: Page) => page.locator("[data-list-block]");

for (const screen of SCREENS) {
  test(`${screen.title} sem conexão a ${WIDE} px: a faixa termina onde a moldura da lista termina`, async ({
    page,
  }) => {
    await page.setViewportSize({ height: HEIGHT, width: WIDE });
    await screen.open(page);
    const notice = offlineNotice(page, screen.notice);
    await expect(notice).toBeVisible();

    const frame = await box(listFrame(page));
    expect(frame.width).toBeCloseTo(screen.framePixels, 0);
    const found = await box(notice);
    expect(found.left).toBeCloseTo(frame.left, 0);
    expect(found.right).toBeCloseTo(frame.right, 0);
  });

  for (const width of NARROW) {
    test(`${screen.title} sem conexão a ${width} px: a faixa tem a largura da tela, a mesma da lista`, async ({
      page,
    }) => {
      await page.setViewportSize({ height: HEIGHT, width });
      await screen.open(page);
      const notice = offlineNotice(page, screen.notice);
      await expect(notice).toBeVisible();

      const frame = await box(listFrame(page));
      const title = await box(
        page.getByRole("heading", {
          exact: true,
          level: 1,
          name: screen.heading,
        })
      );
      const found = await box(notice);
      expect(found.left).toBeCloseTo(title.left, 0);
      expect(found.left).toBeCloseTo(frame.left, 0);
      expect(found.right).toBeCloseTo(frame.right, 0);
      // the lab has the same gutter on both sides and no sidebar
      expect(found.right).toBeCloseTo(width - found.left, 0);
    });
  }
}

const SALE = {
  cancelledAt: null,
  confirmedAt: "2026-10-14T12:00:01.000Z",
  customerId: null,
  customerName: null,
  hasReturns: false,
  id: "0199c2d0-0000-7000-8000-000000001001",
  itemCount: 2,
  occurredAt: NOW,
  occurredOn: "2026-10-14",
  paymentMethod: "pix",
  status: "confirmed",
  totalDue: "219.90",
};

test(`Histórico a ${WIDE} px: o aviso de "Carregar mais" que falhou termina onde a moldura "Vendas" termina`, async ({
  page,
}) => {
  await page.setViewportSize({ height: HEIGHT, width: WIDE });
  await page.clock.setFixedTime(new Date(NOW));
  const server: { failing: boolean } = { failing: false };
  await page.route("**/rpc/sale/list", (route: Route) =>
    route.fulfill({
      body: JSON.stringify({
        json: server.failing
          ? {
              code: "INTERNAL_SERVER_ERROR",
              defined: false,
              message: "no",
              status: 500,
            }
          : { hasMore: true, sales: [SALE] },
        meta: [],
      }),
      contentType: "application/json",
      headers: { ...WORKER_MARK },
      status: server.failing ? 500 : 200,
    })
  );
  await startLab(page, "screen=history", "Histórico de vendas");
  const more = page.getByRole("button", { name: "Carregar mais" });
  await expect(more).toBeVisible();
  server.failing = true;
  await more.click();
  const notice = page.locator('[data-slot="alert"][role="alert"]');
  // the read is tried again before it gives up
  await expect(notice).toBeVisible({ timeout: 20_000 });

  const frame = await box(listFrame(page));
  expect(frame.width).toBeCloseTo(HISTORY_PIXELS, 0);
  const found = await box(notice);
  expect(found.left).toBeCloseTo(frame.left, 0);
  expect(found.right).toBeCloseTo(frame.right, 0);
});

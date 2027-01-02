/// <reference lib="dom" />
import type { Locator, Page } from "@playwright/test";
import { expect } from "@playwright/test";
import {
  DETAIL_SALE_ID,
  saleDetailAnswers,
} from "../e2e-pwa/sale-detail-fixture";
import {
  assertNoPageScroll,
  assertNothingClipped,
  expectReflowFont,
  openReflowViewport,
  reflowTest,
  skipOutsideChromium,
} from "./reflow";
import { serveHealth, serveLabWorker, WORKER_MARK } from "./worker-mark";

/**
 * "Mais detalhes" of the sale detail and "Detalhes" of Pendências keep their label when they open, so the chevron at the
 * end of it is what says they open: down when closed, turned when open, on the same line as the label.
 */
skipOutsideChromium();

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const NOW = new Date("2026-10-14T12:00:00-03:00");
const DETAILS_NAME = /^Detalhes de /;

const answer = (body: string) => ({
  body,
  contentType: "application/json",
  headers: { ...WORKER_MARK },
});
const rpc = (json: unknown) => answer(JSON.stringify({ json, meta: [] }));

async function openSaleDetail(page: Page, width: number, fontPixels: number) {
  const answers: Record<string, unknown> = {
    ...saleDetailAnswers({ withReturn: false }),
    "organization/listMine": { organizations: [ORGANIZATION] },
  };
  await openReflowViewport(page, { fontPixels, width });
  await page.route("**/api/auth/get-session", (route) =>
    route.fulfill(
      answer(JSON.stringify({ session: { id: "s" }, user: { id: "u" } }))
    )
  );
  await serveHealth(page);
  await page.route("**/rpc/**", (route) => {
    const found =
      answers[new URL(route.request().url()).pathname.replace("/rpc/", "")];
    return found === undefined
      ? route.abort("internetdisconnected")
      : route.fulfill(rpc(found));
  });
  await page.clock.setFixedTime(NOW);
  await page.goto(`/sales/detail?saleId=${DETAIL_SALE_ID}`);
  const button = page.getByRole("button", { name: "Mais detalhes" });
  await expect(button).toBeVisible();
  await expectReflowFont(page, fontPixels);
  return button;
}

async function openAttention(page: Page, width: number, fontPixels: number) {
  await openReflowViewport(page, { fontPixels, width });
  await serveLabWorker(page);
  await page.goto("/offline-screens-lab?screen=attention");
  await page.getByLabel("Usuário").fill(`user-${crypto.randomUUID()}`);
  await page.getByRole("button", { exact: true, name: "Iniciar" }).click();
  await expect(page.getByTestId("message")).toContainText("Iniciar: ok", {
    timeout: 20_000,
  });
  const button = page.getByRole("button", { name: DETAILS_NAME }).first();
  await expect(button).toBeVisible();
  await expectReflowFont(page, fontPixels);
  return button;
}

const SCREENS = [
  {
    label: "Mais detalhes",
    name: "Mais detalhes",
    open: openSaleDetail,
    title: "Detalhe da venda",
  },
  {
    label: "Detalhes",
    name: DETAILS_NAME,
    open: openAttention,
    title: "Pendências",
  },
];

const chevronOf = (button: Locator) =>
  button.locator(':scope > svg[aria-hidden="true"]:last-child');

const turnOf = (chevron: Locator) =>
  chevron.evaluate((icon) => getComputedStyle(icon).rotate);

for (const screen of SCREENS) {
  for (const width of [360, 1280]) {
    reflowTest(
      `em ${screen.title}, a ${width} px, "${screen.label}" tem a seta no fim, que vira ao abrir e volta ao fechar`,
      async ({ page }) => {
        const button = await screen.open(page, width, 16);
        await expect(button).toHaveAccessibleName(screen.name);
        await expect(button).toHaveText(screen.label);
        const chevron = chevronOf(button);
        await expect(chevron).toBeVisible();
        await expect(button).toHaveAttribute("aria-expanded", "false");
        await expect.poll(() => turnOf(chevron)).toBe("none");
        await button.click();
        await expect(button).toHaveAttribute("aria-expanded", "true");
        await expect.poll(() => turnOf(chevron)).toBe("180deg");
        await expect(button).toHaveAccessibleName(screen.name);
        await button.click();
        await expect(button).toHaveAttribute("aria-expanded", "false");
        await expect.poll(() => turnOf(chevron)).toBe("none");
      },
      { coarse: width === 360 }
    );
  }

  reflowTest(
    `a 320 px com letra de 20 px, em ${screen.title}, "${screen.label}" e a seta ficam na mesma linha`,
    async ({ page }) => {
      const button = await screen.open(page, 320, 20);
      await expect(chevronOf(button)).toBeVisible();
      const line = await button.evaluate((element) => {
        const range = document.createRange();
        const text = [...element.childNodes].find(
          (node) => node.nodeType === Node.TEXT_NODE
        );
        if (text) {
          range.selectNodeContents(text);
        }
        const label = [...range.getClientRects()];
        const icon = element.querySelector("svg")?.getBoundingClientRect();
        const middle = icon ? icon.top + icon.height / 2 : Number.NaN;
        return {
          iconAfterLabel: (icon?.left ?? Number.NaN) >= (label[0]?.right ?? 0),
          iconOnTheLine:
            middle > (label[0]?.top ?? Number.NaN) &&
            middle < (label[0]?.bottom ?? Number.NaN),
          labelLines: label.length,
        };
      });
      expect(line).toEqual({
        iconAfterLabel: true,
        iconOnTheLine: true,
        labelLines: 1,
      });
      await assertNothingClipped(button);
      await assertNoPageScroll(page);
    }
  );
}

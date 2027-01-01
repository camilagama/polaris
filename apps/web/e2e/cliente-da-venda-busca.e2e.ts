/// <reference lib="dom" />
import type { Locator, Page } from "@playwright/test";
import { expect } from "@playwright/test";
import {
  DETAIL_SALE_ID,
  openSaleAction,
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
import { serveHealth, WORKER_MARK } from "./worker-mark";

/**
 * The search of the customer of a sale at 320 px with the browser font at 20 px (`./reflow`): the field, the list it
 * opens and the button of the footer stay within reach, also in the height the keyboard of a phone leaves, and the
 * customer is chosen and sent with the keyboard alone. Synthetic data only.
 */
skipOutsideChromium();

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const NOW = new Date("2026-10-14T12:00:00-03:00");
const CREATED_AT = new Date(NOW.getTime() - 86_400_000).toISOString();
/** The height left above the keyboard of a small phone. */
const KEYBOARD_HEIGHT = 380;
const SLACK = 1;

const LONG_NAME =
  "MariaAparecidaDosSantosAlbuquerqueFigueiredoNascimentoVasconcelosSampaio";
const LONG_EMAIL =
  "maria.aparecida.dos.santos.albuquerque@distribuidoraaurora.com.br";

const customer = (
  position: number,
  name: string,
  contact: { email?: string; phone?: string }
) => ({
  anonymizedAt: null,
  archivedAt: null,
  createdAt: CREATED_AT,
  email: contact.email ?? null,
  id: `0199c2d0-0000-7000-8000-${String(900 + position).padStart(12, "0")}`,
  name,
  notes: null,
  organizationId: ORGANIZATION.id,
  phone: contact.phone ?? null,
  status: "active",
  updatedAt: CREATED_AT,
  version: 1,
});

const CUSTOMERS = [
  ...Array.from({ length: 12 }, (_, index) =>
    customer(index, `Cliente ${String(index + 1).padStart(2, "0")}`, {
      phone: `119000000${String(index + 1).padStart(2, "0")}`,
    })
  ),
  customer(20, "João Lima", { phone: "11988887777" }),
  customer(21, LONG_NAME, { email: LONG_EMAIL }),
];

const rpc = (json: unknown) => ({
  body: JSON.stringify({ json, meta: [] }),
  contentType: "application/json",
  headers: { ...WORKER_MARK },
});

/** The sale detail with its dialog "Trocar cliente" open; the calls to each procedure are written in `asked`. */
async function openSwitch(page: Page) {
  const answers: Record<string, unknown> = {
    ...saleDetailAnswers({ withReturn: true }),
    "customer/list": { customers: CUSTOMERS },
    "organization/listMine": { organizations: [ORGANIZATION] },
  };
  const asked: string[] = [];
  await openReflowViewport(page);
  await page.route("**/api/auth/get-session", (route) =>
    route.fulfill({
      body: JSON.stringify({ session: { id: "s" }, user: { id: "u" } }),
      contentType: "application/json",
      headers: { ...WORKER_MARK },
    })
  );
  await serveHealth(page);
  await page.route("**/rpc/**", (route) => {
    const procedure = new URL(route.request().url()).pathname.replace(
      "/rpc/",
      ""
    );
    asked.push(procedure);
    const found = answers[procedure];
    return found === undefined
      ? route.abort("internetdisconnected")
      : route.fulfill(rpc(found));
  });
  await page.clock.setFixedTime(NOW);
  await page.goto(`/sales/detail?saleId=${DETAIL_SALE_ID}`);
  await expect(page.locator("[data-sale-customer]")).toBeVisible();
  await expectReflowFont(page, 20);
  await openSaleAction(page, "Trocar cliente");
  const dialog = page.getByRole("dialog", { name: "Trocar cliente" });
  const field = dialog.getByRole("combobox", { exact: true, name: "Cliente" });
  await expect(field).toBeVisible();
  const send = dialog.getByRole("button", {
    exact: true,
    name: "Trocar cliente",
  });
  return { asked, dialog, field, send };
}

/** The whole box is inside the window: it can be seen and touched without scrolling the page. */
async function expectWithinWindow(page: Page, target: Locator, what: string) {
  await expect(async () => {
    const box = await target.boundingBox();
    const size = page.viewportSize();
    expect(box, `${what} está na tela`).not.toBeNull();
    expect(box?.x ?? -1, `${what}: esquerda`).toBeGreaterThanOrEqual(-SLACK);
    expect(box?.y ?? -1, `${what}: topo`).toBeGreaterThanOrEqual(-SLACK);
    expect(
      (box?.x ?? 0) + (box?.width ?? 0),
      `${what}: direita`
    ).toBeLessThanOrEqual((size?.width ?? 0) + SLACK);
    expect(
      (box?.y ?? 0) + (box?.height ?? 0),
      `${what}: base`
    ).toBeLessThanOrEqual((size?.height ?? 0) + SLACK);
  }).toPass();
}

reflowTest(
  "a 320 px com letra de 20 px a lista da busca de cliente cabe na janela, sem cortar nome, telefone nem e-mail, e o rodapé segue alcançável",
  async ({ page }) => {
    const { dialog, field, send } = await openSwitch(page);
    await field.click();
    const list = page.getByRole("listbox");
    await expect(list).toBeVisible();
    await expectWithinWindow(
      page,
      page.locator('[data-slot="combobox-content"]'),
      "a lista"
    );
    // the whole list: the phones of every row and the long name and e-mail
    await assertNothingClipped(page.locator('[data-slot="combobox-content"]'));
    await field.pressSequentially("maria");
    const option = page.getByRole("option");
    await expect(option).toHaveCount(1);
    await expect(option).toContainText(LONG_EMAIL);
    await assertNothingClipped(page.locator('[data-slot="combobox-content"]'));
    await option.click();
    await expect(list).toBeHidden();
    await expect(field).toHaveValue(LONG_NAME);
    await expect(dialog.getByText(LONG_EMAIL)).toBeVisible();
    await assertNothingClipped(dialog);
    await expectWithinWindow(page, send, "o botão do rodapé");
    await assertNoPageScroll(page);
  }
);

reflowTest(
  "a 320 px com letra de 20 px, na altura que o teclado do celular deixa, o cliente se escolhe e se envia só com o teclado",
  async ({ page }) => {
    const { asked, field, send } = await openSwitch(page);
    await page.setViewportSize({ height: KEYBOARD_HEIGHT, width: 320 });
    await field.focus();
    await page.keyboard.type("cliente 1");
    const popup = page.locator('[data-slot="combobox-content"]');
    await expect(page.getByRole("option")).toHaveCount(4);
    await expectWithinWindow(page, popup, "a lista");
    await page.keyboard.press("ArrowDown");
    await expectWithinWindow(
      page,
      page.locator('[data-slot="combobox-item"][data-highlighted]'),
      "a opção destacada"
    );
    await page.keyboard.press("Enter");
    await expect(popup).toBeHidden();
    await expect(field).toHaveValue("Cliente 10");
    await expectWithinWindow(page, send, "o botão do rodapé");
    expect(asked.filter((name) => name === "sale/reassignCustomer")).toEqual(
      []
    );
    // "Limpar busca", "Novo cliente", "Cancelar" and the button that sends
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await expect(send).toBeFocused();
    await page.keyboard.press("Enter");
    await expect
      .poll(() => asked.filter((name) => name === "sale/reassignCustomer"))
      .toHaveLength(1);
    expect(asked.filter((name) => name === "customer/list")).toHaveLength(1);
  }
);

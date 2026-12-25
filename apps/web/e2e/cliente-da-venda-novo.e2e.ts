/// <reference lib="dom" />
import type { Page } from "@playwright/test";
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

skipOutsideChromium();

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const NOW = new Date("2026-10-14T12:00:00-03:00");
const CREATED_AT = new Date(NOW.getTime() - 86_400_000).toISOString();
const NEW_NAME = "Zulmira Albuquerque Figueiredo Nascimento";
const NEW_PHONE = "11977776666";

const customer = (position: number, name: string, phone: string) => ({
  anonymizedAt: null,
  archivedAt: null,
  createdAt: CREATED_AT,
  email: null,
  id: `0199c2d0-0000-7000-8000-${String(900 + position).padStart(12, "0")}`,
  name,
  notes: null,
  organizationId: ORGANIZATION.id,
  phone,
  status: "active",
  updatedAt: CREATED_AT,
  version: 1,
});

const rpc = (json: unknown) => ({
  body: JSON.stringify({ json, meta: [] }),
  contentType: "application/json",
  headers: { ...WORKER_MARK },
});

async function openSwitch(page: Page) {
  const answers: Record<string, unknown> = {
    ...saleDetailAnswers({ withReturn: true }),
    "customer/create": customer(2, NEW_NAME, NEW_PHONE),
    "customer/findPossibleDuplicates": { matches: [] },
    "customer/list": { customers: [customer(1, "João Lima", "11988887777")] },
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
  // by their content: the dialog under another leaves the accessibility tree
  const dialogs = page.locator('[data-slot="dialog-content"]');
  const choice = dialogs.filter({ hasText: "Trocar cliente" });
  const form = dialogs.filter({ hasText: "Cadastrar cliente" });
  const field = choice.getByRole("combobox", { exact: true, name: "Cliente" });
  await expect(field).toBeVisible();
  const newCustomer = choice.getByRole("button", {
    exact: true,
    name: "Novo cliente",
  });
  // the one inside the list of a search with no match
  const inList = page
    .locator('[data-slot="combobox-content"]')
    .getByRole("button", { exact: true, name: "Novo cliente" });
  return { asked, choice, field, form, inList, newCustomer };
}

reflowTest(
  "a 320 px com letra de 20 px, de uma busca sem resultado o teclado leva ao 'Novo cliente', e o cadastrado fica escolhido sem associar",
  async ({ page }) => {
    const { asked, choice, field, form, inList } = await openSwitch(page);
    await field.focus();
    await page.keyboard.type(NEW_NAME);
    await expect(
      page.getByText(`Nenhum cliente com “${NEW_NAME}”.`)
    ).toBeVisible();
    await page.keyboard.press("Tab");
    await expect(inList).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(form.getByLabel("Nome")).toHaveValue(NEW_NAME);
    await assertNothingClipped(form);
    await form.getByLabel("Telefone", { exact: true }).fill(NEW_PHONE);
    await form.getByRole("button", { name: "Cadastrar cliente" }).click();
    await expect(form).toBeHidden();
    await expect(
      choice.getByText("Cliente cadastrado.", { exact: true })
    ).toBeVisible();
    await expect(field).toHaveValue(NEW_NAME);
    await assertNothingClipped(choice);
    await assertNoPageScroll(page);
    expect(asked.filter((name) => name === "customer/create")).toHaveLength(1);
    expect(asked.filter((name) => name === "sale/reassignCustomer")).toEqual(
      []
    );
  }
);

reflowTest(
  "no celular, 'voltar' e Esc fecham só o formulário de novo cliente; o 'voltar' seguinte fecha a troca",
  async ({ page }) => {
    const { choice, field, form, newCustomer } = await openSwitch(page);
    await newCustomer.click();
    await expect(form.getByLabel("Nome")).toBeVisible();
    await page.goBack();
    await expect(form).toBeHidden();
    await expect(field).toBeVisible();
    await newCustomer.click();
    await expect(form.getByLabel("Nome")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(form).toBeHidden();
    await expect(field).toBeVisible();
    await page.goBack();
    await expect(choice).toBeHidden();
    await expect(page.locator("[data-sale-customer]")).toBeVisible();
  }
);

const LONG_WORD = "abcdefghij".repeat(6);

/** The window a phone leaves with its keyboard open, with a word typed with no space: the model of the Nova venda. */
reflowTest(
  "a 320x340, a busca sem resultado traz 'Novo cliente' inteiro na lista; Tab, Esc e 'Cancelar' não perdem o foco nem o texto",
  async ({ page }) => {
    const { choice, field, form, inList } = await openSwitch(page);
    await page.setViewportSize({ height: 340, width: 320 });
    const list = page.locator('[data-slot="combobox-content"]');
    const sentence = page.getByText(`Nenhum cliente com “${LONG_WORD}”.`);
    await field.fill(LONG_WORD);
    await expect(sentence).toBeInViewport({ ratio: 1 });
    await expect(inList).toBeInViewport({ ratio: 1 });
    // the list scrolls on its own, so a word that widens it does not widen the page: both are measured
    const overflow = await sentence.evaluate((element) => {
      const popup = element.closest('[data-slot="combobox-content"]');
      return {
        list: popup ? popup.scrollWidth - popup.clientWidth : null,
        page:
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      };
    });
    expect(overflow).toEqual({ list: 0, page: 0 });

    await field.press("Tab");
    await expect(inList).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(field).toBeFocused();
    await expect(list).toBeVisible();
    await page.keyboard.press("Tab");
    await expect(inList).toBeFocused();
    // Esc on the button closes the list and leaves the choice of the customer open
    await page.keyboard.press("Escape");
    await expect(list).toBeHidden();
    await expect(field).toBeFocused();
    await expect(choice).toBeVisible();

    const under = choice.getByRole("button", {
      exact: true,
      name: "Novo cliente",
    });
    const openAndClose = async (close: () => Promise<void>) => {
      await field.fill("");
      await field.fill(LONG_WORD);
      await inList.click();
      await expect(form.getByLabel("Nome")).toHaveValue(LONG_WORD);
      await expect(list).toBeHidden();
      await close();
      await expect(form).toBeHidden();
      await expect(under).toBeFocused();
      await expect(field).toHaveValue(LONG_WORD);
    };
    await openAndClose(() =>
      form.getByRole("button", { name: "Cancelar" }).click()
    );
    await openAndClose(() => page.keyboard.press("Escape"));
  }
);

reflowTest(
  "o 'voltar' que fecha a troca guarda o que foi digitado no formulário de novo cliente",
  async ({ page }) => {
    const { choice, form, newCustomer } = await openSwitch(page);
    await newCustomer.click();
    await form.getByLabel("Nome").fill(NEW_NAME);
    await page.goBack();
    await expect(form).toBeHidden();
    await page.goBack();
    await expect(choice).toBeHidden();
    await openSaleAction(page, "Trocar cliente");
    await newCustomer.click();
    await expect(form.getByLabel("Nome")).toHaveValue(NEW_NAME);
  }
);

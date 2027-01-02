/// <reference lib="dom" />
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { chooseSelectOption } from "./select-option";
import { serveLabWorker, WORKER_MARK } from "./worker-mark";

/**
 * Enter inside a field of "Nova venda" neither confirms the sale nor takes the focus away: only the button does. It is
 * proved in a browser because happy-dom does not guarantee the implicit submission of HTML. Lab of the offline screens:
 * the reads and the confirmation are answered here, and the confirmation never gets an answer.
 */
const SHIRT_OPTION = /Camiseta do laboratório · Azul/;
const SUBMITS = "data-submits";
const NOW = new Date("2026-10-01T12:00:00-03:00");
const STAMP = NOW.toISOString();

const PROFILE = {
  archivedAt: null,
  createdAt: STAMP,
  id: "0199c2d0-0000-7000-8000-0000000000c1",
  name: "Maquininha do laboratório",
  organizationId: "0199c2d0-0000-7000-8000-00000000a001",
  rules: [],
  status: "active",
  updatedAt: STAMP,
  version: 1,
};

interface Sent {
  count: number;
}

async function openSaleLab(page: Page): Promise<Sent> {
  const sent: Sent = { count: 0 };
  await page.clock.setFixedTime(NOW);
  await page.route("**/rpc/paymentProfile/list", (route) =>
    route.fulfill({
      body: JSON.stringify({ json: { profiles: [PROFILE] }, meta: [] }),
      contentType: "application/json",
      headers: { ...WORKER_MARK },
    })
  );
  await page.route("**/rpc/sale/confirm", (route) => {
    sent.count += 1;
    return route.abort("connectionreset");
  });
  await serveLabWorker(page);
  await page.goto("/offline-screens-lab?screen=sale");
  await page.getByLabel("Usuário").fill(`user-${crypto.randomUUID()}`);
  await page.getByRole("button", { exact: true, name: "Iniciar" }).click();
  await expect(page.getByTestId("message")).toContainText(
    "Iniciar: ok (ready)",
    { timeout: 20_000 }
  );
  await expect(
    page.getByRole("heading", { exact: true, name: "Nova venda" })
  ).toBeVisible();
  return sent;
}

const saleForm = (page: Page) =>
  page.getByRole("form", { exact: true, name: "Nova venda" });

/** One shirt at R$ 300,00 with the method and the profile chosen: a sale the button would confirm. */
async function fillValidSale(page: Page): Promise<Locator> {
  await page.getByLabel("Rede disponível").uncheck();
  const item = page.getByRole("group", { exact: true, name: "Item 1" });
  await item.getByLabel("Produto ou variante").fill("camiseta azul");
  await page.getByRole("option", { name: SHIRT_OPTION }).click();
  await page.getByLabel("Rede disponível").check();
  await item.getByLabel("Quantidade").fill("1");
  await item.getByLabel("Preço cobrado").fill("300,00");
  await page
    .getByRole("radiogroup", { name: "Método de pagamento" })
    .getByRole("radio", { name: "Crédito" })
    .check();
  await page.getByLabel("Número de parcelas").fill("3");
  await chooseSelectOption(saleForm(page), "Quem parcela", "Lojista (eu)");
  await chooseSelectOption(saleForm(page), "Forma de receber", "Não informar");
  return item;
}

/**
 * Enter with the focus on the field. The count on the form grows with a submit of any kind, so it answers at once,
 * without waiting for a request that should never be made; the microtask in which the checkbox submits has run by the
 * next round trip to the page.
 */
async function enterStaysIn(page: Page, field: Locator, sent: Sent) {
  await field.focus();
  await page.keyboard.press("Enter");
  await expect(saleForm(page)).not.toHaveAttribute(SUBMITS);
  await expect(field).toBeFocused();
  expect(sent.count).toBe(0);
}

async function watchSubmits(page: Page) {
  await saleForm(page).evaluate((form, attribute) => {
    form.addEventListener("submit", () => {
      const before = Number(form.getAttribute(attribute) ?? "0");
      form.setAttribute(attribute, String(before + 1));
    });
  }, SUBMITS);
}

test("AC-1.1: Enter em Preço cobrado (un.) não envia a venda e o foco fica no campo", async ({
  page,
}) => {
  const sent = await openSaleLab(page);
  const item = await fillValidSale(page);
  await watchSubmits(page);
  await enterStaysIn(page, item.getByLabel("Preço cobrado"), sent);
  // the sale was valid all along: the button sends it
  await page.getByRole("button", { name: "Confirmar venda" }).click();
  await expect.poll(() => sent.count).toBe(1);
  await expect(saleForm(page)).toHaveAttribute(SUBMITS, "1");
});

const FIELDS: {
  field: (page: Page) => Locator;
  name: string;
}[] = [
  { field: (page) => page.getByLabel("Quantidade"), name: "Quantidade" },
  {
    field: (page) => page.getByLabel("Preço de tabela"),
    name: "Preço de tabela (un.)",
  },
  {
    field: (page) => page.getByLabel("Número de parcelas"),
    name: "Número de parcelas",
  },
  {
    field: (page) => page.getByRole("radio", { name: "Crédito" }),
    name: "opção de método de pagamento",
  },
  {
    field: (page) =>
      page.getByRole("checkbox", {
        name: "Pretendo antecipar este recebimento",
      }),
    name: "caixa Pretendo antecipar este recebimento",
  },
];

for (const { field, name } of FIELDS) {
  test(`AC-1.2: Enter em ${name} não envia a venda e o foco fica no campo`, async ({
    page,
  }) => {
    const sent = await openSaleLab(page);
    await fillValidSale(page);
    await watchSubmits(page);
    await enterStaysIn(page, field(page), sent);
  });
}

test("AC-1.2: Enter na Hora e no valor do ajuste não envia a venda", async ({
  page,
}) => {
  const sent = await openSaleLab(page);
  await fillValidSale(page);
  await page.getByRole("button", { name: "Alterar data e ajustes" }).click();
  await page.getByRole("button", { name: "Adicionar ajuste" }).click();
  const adjustment = page.getByRole("group", {
    exact: true,
    name: "Ajuste 1",
  });
  await chooseSelectOption(adjustment, "Tipo de ajuste", "Desconto");
  await chooseSelectOption(adjustment, "Como informar", "Valor fixo (R$)");
  await adjustment.getByLabel("Valor", { exact: true }).fill("10,00");
  await watchSubmits(page);
  await enterStaysIn(
    page,
    adjustment.getByLabel("Valor", { exact: true }),
    sent
  );
  await enterStaysIn(page, page.getByLabel("Hora", { exact: true }), sent);
});

test("AC-1.2: Enter nos campos do pagamento dividido (Valor, parcelas e antecipação das duas partes) não envia a venda", async ({
  page,
}) => {
  const sent = await openSaleLab(page);
  await fillValidSale(page);
  await page
    .getByRole("button", { exact: true, name: "Dividir pagamento" })
    .click();
  const part = (ordinal: 1 | 2) =>
    page.getByRole("group", { exact: true, name: `Parte ${ordinal}` });
  await part(1).getByLabel("Valor").fill("100,00");
  await chooseSelectOption(part(2), "Método", "Crédito");
  await part(2).getByLabel("Número de parcelas").fill("2");
  await chooseSelectOption(part(2), "Quem parcela", "Lojista (eu)");
  await chooseSelectOption(part(2), "Forma de receber", "Não informar");
  await watchSubmits(page);
  for (const ordinal of [1, 2] as const) {
    for (const field of [
      part(ordinal).getByLabel("Valor"),
      part(ordinal).getByLabel("Número de parcelas"),
      part(ordinal).getByRole("checkbox", {
        name: "Pretendo antecipar este recebimento",
      }),
    ]) {
      // biome-ignore lint/performance/noAwaitInLoops: one focus and one key at a time on the same page
      await enterStaysIn(page, field, sent);
    }
  }
  await page.getByRole("button", { name: "Confirmar venda" }).click();
  await expect.poll(() => sent.count).toBe(1);
  await expect(saleForm(page)).toHaveAttribute(SUBMITS, "1");
});

test("Enter numa lista de opções ou no Dia abre a escolha, como antes, e não envia a venda", async ({
  page,
}) => {
  const sent = await openSaleLab(page);
  await fillValidSale(page);
  await page.getByRole("button", { name: "Alterar data e ajustes" }).click();
  await watchSubmits(page);
  for (const name of ["Quem parcela", "Forma de receber"]) {
    const trigger = page.getByRole("combobox", { exact: true, name });
    // biome-ignore lint/performance/noAwaitInLoops: one list open at a time
    await trigger.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("listbox")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();
  }
  const day = page.locator("#sale-occurred-day");
  await day.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("grid")).toBeVisible();
  await expect(saleForm(page)).not.toHaveAttribute(SUBMITS);
  expect(sent.count).toBe(0);
});

for (const key of ["Enter", " "] as const) {
  test(`AC-1.3: ${key === " " ? "Espaço" : key} com o foco em Confirmar venda confirma uma vez só`, async ({
    page,
  }) => {
    const sent = await openSaleLab(page);
    await fillValidSale(page);
    await watchSubmits(page);
    await page.getByRole("button", { name: "Confirmar venda" }).focus();
    await page.keyboard.press(key);
    // the answer never comes: the sale is locked with the way to keep it, and nothing else was sent
    await expect(
      page.getByRole("button", { name: "Guardar esta venda neste aparelho" })
    ).toBeVisible();
    await expect(saleForm(page)).toHaveAttribute(SUBMITS, "1");
    expect(sent.count).toBe(1);
  });
}

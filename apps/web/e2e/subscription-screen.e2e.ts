/// <reference lib="dom" />
import type { Page, Route } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { backToList, openSettingsTab } from "./settings-nav";
import { serveHealth, WORKER_MARK } from "./worker-mark";

/**
 * The Assinatura (corte assinatura-e-cancelar, AC-8 to AC-19 and AC-35; design da Assinatura v2, § 11) in the real route,
 * with the API answered by the test: each state of `billing.readPlan`, the offer with the catalog's prices and the
 * server's methods, the card's checkout (one call for a double click), the return of the card's page read again
 * every 5 s, Pix Automático with its code and its page and no "7 dias", each refusal of the checkout with its own
 * text, no plan of before offline, the place in the menu (2 taps on the phone) and the notice of grace at the top.
 */
const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const SESSION_USER = {
  email: "dona@exemplo.test",
  id: "u",
  name: "Ana Dona",
};
/** The provider's page of the card: the test answers it, so nothing leaves the machine. */
const CARD_PAGE = "https://sandbox.asaas.com/c/checkout-e2e";
const PIX_PAGE = "https://app.woovi-sandbox.com/pay/e2e";
const PIX_CODE =
  "00020126580014br.gov.bcb.pix0136a1b2c3d4-0000-4000-8000-0000000000075204000053039865802BR5909POLARIS6009SANTAREM62070503***6304A1B2";
/** The names the tests look for (regular expressions at the top level). */
const MONTHLY = /Mensal/;
const CARD = /Cartão de crédito/;
const ANNUAL = /Anual/;
const NO_CARD_PROMISE = /sem cartão/i;
const PIX = /Pix Automático/;
const PHONE = /telefone/i;
const FREE_WORD = /grátis/;
const SUBSCRIBE_ACTION = /Assinar|Começar/;
const REFUND_WORD = /reembolso/i;
const REAIS_SIGN = /R\$/;
/** `23/10/2026` at noon in São Paulo: the first charge of a trial started now is on `30/10/2026`. */
const NOW = new Date("2026-10-23T15:00:00.000Z");

const rpc = (json: unknown, status = 200) => ({
  body: JSON.stringify({ json, meta: [] }),
  contentType: "application/json",
  headers: { ...WORKER_MARK },
  status,
});
const refusal = (code: string, status: number, data: unknown) =>
  rpc({ code, data, defined: false, message: code, status }, status);

type Plan = Record<string, unknown>;

/** A Free store with the trial available, as the server reads it; each test changes what it needs. */
const plan = (overrides: Plan = {}): Plan => ({
  accessEndsAt: null,
  cycleMonths: null,
  kept: { historyMonths: 3, products: 18, sales: 47 },
  limits: { goals: 1, images: 50, variants: 50 },
  method: null,
  nextCharge: null,
  offer: {
    methods: ["card", "pix_automatic"],
    prices: [
      { amount: "249.00", cycleMonths: 12 },
      { amount: "24.90", cycleMonths: 1 },
    ],
  },
  recovery: null,
  refund: null,
  refundPending: false,
  refundWindowEndedOn: null,
  renewalCancelled: false,
  resubscribeFrom: null,
  state: "free",
  trialAvailable: true,
  usage: { goals: 1, images: 12, variants: 38 },
  ...overrides,
});
const SUBSCRIPTION_URL = /\/configuracoes\?aba=assinatura$/;
const ACTIVE = plan({
  accessEndsAt: "2026-11-24T03:00:00.000Z",
  cycleMonths: 1,
  // the Pro's limits, as the catalog gives them (not the Free's, which would put 2 of 1 on a Pro store)
  limits: { goals: 3, images: 5000, variants: 2000 },
  method: "card",
  nextCharge: { amount: "24.90", cycleMonths: 1, on: "2026-11-23" },
  state: "active",
  usage: { goals: 2, images: 12, variants: 38 },
});
const GRACE = plan({
  accessEndsAt: "2026-10-31T03:00:00.000Z",
  cycleMonths: 1,
  method: "card",
  state: "grace",
});

interface ScreenOptions {
  billingSelfService?: boolean;
  /** What `billing/startCheckout` answers, in order; the last one repeats. */
  checkouts?: ReadonlyArray<(route: Route) => Promise<void>>;
  path?: string;
  /** What `billing/readPlan` answers, in order; the last one repeats. */
  plans?: ReadonlyArray<Plan | ((route: Route) => Promise<void>)>;
  role?: string;
}

interface Calls {
  checkouts: Record<string, unknown>[];
  reads: number;
  sessions: number;
}

async function openScreen(
  page: Page,
  {
    billingSelfService = true,
    checkouts = [],
    path = "/configuracoes?aba=assinatura",
    plans = [plan()],
    role = "owner",
  }: ScreenOptions = {}
): Promise<Calls> {
  const calls: Calls = { checkouts: [], reads: 0, sessions: 0 };
  await page.route("**/api/auth/get-session", (route) => {
    calls.sessions += 1;
    return route.fulfill({
      body: JSON.stringify({ session: { id: "s" }, user: SESSION_USER }),
      contentType: "application/json",
      headers: { ...WORKER_MARK },
    });
  });
  await serveHealth(page);
  await page.route("https://sandbox.asaas.com/**", (route) =>
    route.fulfill({
      body: "<!doctype html><title>Asaas</title><p>Página de pagamento</p>",
      contentType: "text/html",
    })
  );
  await page.route("**/rpc/**", (route) => {
    const procedure = new URL(route.request().url()).pathname.replace(
      "/rpc/",
      ""
    );
    if (procedure === "organization/listMine") {
      return route.fulfill(
        rpc({
          billingSelfService,
          organizations: [{ ...ORGANIZATION, role }],
        })
      );
    }
    if (procedure === "billing/readPlan") {
      const answer = plans[Math.min(calls.reads, plans.length - 1)];
      calls.reads += 1;
      if (typeof answer === "function") {
        return answer(route);
      }
      return route.fulfill(rpc(answer));
    }
    if (procedure === "billing/startCheckout") {
      const { json } = route.request().postDataJSON() as {
        json: Record<string, unknown>;
      };
      calls.checkouts.push(json);
      const answer =
        checkouts[Math.min(calls.checkouts.length - 1, checkouts.length - 1)];
      return answer ? answer(route) : route.abort("internetdisconnected");
    }
    return route.abort("internetdisconnected");
  });
  await page.goto(path);
  return calls;
}

/** The Assinatura is a tab of Configurações (map of navigation, § 1): its title is under the h1 of the screen. */
const title = (page: Page) =>
  page.getByRole("heading", { exact: true, level: 2, name: "Assinatura" });
const planTitle = (page: Page) => page.locator("#subscription-plan-title");
const planBlock = (page: Page) =>
  page.locator('[aria-labelledby="subscription-plan-title"]');
const terms = (page: Page) => page.getByTestId("subscription-terms");

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(NOW);
});

test("as três contagens são linhas sem caixa: sem borda nem fundo próprio, com o número à direita da barra", async ({
  page,
}) => {
  await page.setViewportSize({ height: 800, width: 1280 });
  await openScreen(page);
  await expect(planTitle(page)).toHaveText("Plano Free");
  const bar = page.getByRole("progressbar", { name: "Variantes: 38 de 50" });
  await expect(bar).toBeVisible();
  const lines = page.locator("[data-usage-lines] > div");
  await expect(lines).toHaveCount(3);
  const styles = await lines.evaluateAll((elements) =>
    elements.map((element) => {
      const computed = getComputedStyle(element);
      return {
        background: computed.backgroundColor,
        borders: [
          computed.borderTopWidth,
          computed.borderRightWidth,
          computed.borderBottomWidth,
          computed.borderLeftWidth,
        ],
        radius: computed.borderTopLeftRadius,
      };
    })
  );
  for (const style of styles) {
    expect(style.borders).toEqual(["0px", "0px", "0px", "0px"]);
    expect(style.background).toBe("rgba(0, 0, 0, 0)");
    expect(style.radius).toBe("0px");
  }
  const barBox = await bar.boundingBox();
  const number = await page
    .locator("[data-usage-lines] > div")
    .first()
    .getByText("de 50")
    .boundingBox();
  const label = await page
    .getByText("Variantes", { exact: true })
    .boundingBox();
  if (!(barBox && number && label)) {
    throw new Error("the first line has no box");
  }
  expect(label.x + label.width).toBeLessThanOrEqual(barBox.x + 1);
  expect(number.x).toBeGreaterThanOrEqual(barBox.x + barBox.width - 1);
});

for (const width of [640, 760, 1280]) {
  test(`com a linha de metas no limite, "3 de 3" e "no limite" ficam numa linha, as três linhas de uso têm a mesma altura e as barras o mesmo trecho a ${width} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ height: 800, width });
    await openScreen(page, {
      plans: [{ ...ACTIVE, usage: { goals: 3, images: 12, variants: 38 } }],
    });
    const bar = page.getByRole("progressbar", {
      name: "Metas em andamento: 3 de 3, no limite",
    });
    await expect(bar).toBeVisible();
    const lines = page.locator("[data-usage-lines] > div");
    await expect(lines).toHaveCount(3);
    const boxes = await lines.evaluateAll((elements) =>
      elements.map((element) => {
        const rect = (node: Element | null) => {
          const box = node?.getBoundingClientRect();
          return box
            ? {
                height: box.height,
                left: box.left,
                right: box.right,
                top: box.top,
              }
            : null;
        };
        return {
          badge: rect(element.querySelector('[data-slot="badge"]')),
          bar: rect(element.querySelector('[role="progressbar"]')),
          line: element.getBoundingClientRect().toJSON() as {
            height: number;
            right: number;
          },
          number: rect(
            element.querySelector("p:nth-of-type(2) > span:first-child")
          ),
        };
      })
    );
    const [first, second, limit] = boxes;
    if (!(first && second && limit?.badge && limit.number)) {
      throw new Error("the lines have no box");
    }
    expect(Math.abs(limit.badge.top - limit.number.top)).toBeLessThanOrEqual(
      limit.number.height
    );
    expect(limit.badge.right).toBeLessThanOrEqual(limit.number.left + 1);
    expect(Math.abs(limit.line.height - first.line.height)).toBeLessThanOrEqual(
      1
    );
    expect(
      Math.abs(second.line.height - first.line.height)
    ).toBeLessThanOrEqual(1);
    for (const other of [second, limit]) {
      expect(
        Math.abs((other.bar?.left ?? 0) - (first.bar?.left ?? 0))
      ).toBeLessThanOrEqual(1);
      expect(
        Math.abs((other.bar?.right ?? 0) - (first.bar?.right ?? 0))
      ).toBeLessThanOrEqual(1);
    }
    expect(limit.badge.right).toBeLessThanOrEqual(limit.line.right + 1);
  });
}

for (const width of [360, 1280]) {
  for (const scheme of ["light", "dark"] as const) {
    test(`com a linha de metas no limite, os três números terminam na mesma borda a ${width} px, tema ${scheme === "light" ? "claro" : "escuro"}`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ height: 800, width });
      await openScreen(page);
      await expect(
        page.getByRole("progressbar", {
          name: "Metas em andamento: 1 de 1, no limite",
        })
      ).toBeVisible();
      const lines = page.locator("[data-usage-lines] > div");
      await expect(lines).toHaveCount(3);
      const edges = await lines.evaluateAll((elements) =>
        elements.map((element) => {
          const figure = element.querySelector(
            "p:nth-of-type(2) > span:first-child"
          );
          const badge = element.querySelector('[data-slot="badge"]');
          return {
            badgeRight: badge?.getBoundingClientRect().right ?? null,
            figureLeft: figure?.getBoundingClientRect().left ?? 0,
            figureRight: figure?.getBoundingClientRect().right ?? 0,
          };
        })
      );
      const [first, second, limit] = edges;
      if (!(first && second && limit) || limit.badgeRight === null) {
        throw new Error("the lines have no box");
      }
      expect(
        Math.abs(second.figureRight - first.figureRight)
      ).toBeLessThanOrEqual(1);
      expect(
        Math.abs(limit.figureRight - first.figureRight)
      ).toBeLessThanOrEqual(1);
      expect(limit.badgeRight).toBeLessThanOrEqual(limit.figureLeft + 1);
    });
  }
}

for (const scheme of ["light", "dark"] as const) {
  for (const rootFontSize of [null, "20px"]) {
    test(`a 320 px com "Metas em andamento" no limite, o rótulo fica numa linha e nada vaza, tema ${scheme === "light" ? "claro" : "escuro"}, letra ${rootFontSize ?? "normal"}`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ height: 640, width: 320 });
      await openScreen(page);
      if (rootFontSize) {
        await page.evaluate((size) => {
          document.documentElement.style.fontSize = size;
        }, rootFontSize);
      }
      const bar = page.getByRole("progressbar", {
        name: "Metas em andamento: 1 de 1, no limite",
      });
      await expect(bar).toBeVisible();
      const line = page.locator("[data-usage-lines] > div").nth(2);
      const label = line.getByText("Metas em andamento", { exact: true });
      const lineHeight = await label.evaluate((el) =>
        Number.parseFloat(getComputedStyle(el).lineHeight)
      );
      const labelBox = await label.boundingBox();
      const lineBox = await line.boundingBox();
      const badgeBox = await line.getByText("no limite").boundingBox();
      if (!(labelBox && lineBox && badgeBox)) {
        throw new Error("the line has no box");
      }
      expect(labelBox.height).toBeLessThan(lineHeight * 1.5);
      expect(badgeBox.x + badgeBox.width).toBeLessThanOrEqual(
        lineBox.x + lineBox.width + 1
      );
      expect(labelBox.x + labelBox.width).toBeLessThanOrEqual(
        lineBox.x + lineBox.width + 1
      );
      expect(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth <=
            document.documentElement.clientWidth
        )
      ).toBe(true);
    });
  }
}

const NUMBER_FIGURE_TOLERANCE = 1;

const measureUsageLines = (page: Page) =>
  page.locator("[data-usage-lines] > div").evaluateAll((elements) =>
    elements.map((element) => {
      const figure = element.querySelector(
        "p:nth-of-type(2) > span:first-child"
      );
      const badge = element.querySelector('[data-slot="badge"]');
      const figureBox = figure?.getBoundingClientRect();
      const badgeBox = badge?.getBoundingClientRect();
      if (!figureBox) {
        throw new Error("the usage line has no number");
      }
      return {
        badge: badgeBox
          ? {
              bottom: badgeBox.bottom,
              right: badgeBox.right,
              top: badgeBox.top,
            }
          : null,
        figure: {
          left: figureBox.left,
          right: figureBox.right,
          top: figureBox.top,
        },
      };
    })
  );

for (const width of [360, 1280]) {
  for (const scheme of ["light", "dark"] as const) {
    test(`com a linha de metas acima do limite, os três números terminam na mesma borda e o selo fica ${width === 360 ? "ao lado" : "em cima"} do número a ${width} px, tema ${scheme === "light" ? "claro" : "escuro"}`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ height: 800, width });
      await openScreen(page, {
        plans: [{ ...ACTIVE, usage: { goals: 4, images: 12, variants: 38 } }],
      });
      await expect(
        page.getByRole("progressbar", {
          name: "Metas em andamento: 4 de 3, acima do limite",
        })
      ).toBeVisible();
      await expect(page.locator("[data-usage-lines] > div")).toHaveCount(3);
      const [first, second, over] = await measureUsageLines(page);
      if (!(first && second && over?.badge)) {
        throw new Error("the lines have no box");
      }
      expect(
        Math.abs(second.figure.right - first.figure.right)
      ).toBeLessThanOrEqual(NUMBER_FIGURE_TOLERANCE);
      expect(
        Math.abs(over.figure.right - first.figure.right)
      ).toBeLessThanOrEqual(NUMBER_FIGURE_TOLERANCE);
      if (width === 360) {
        expect(over.badge.right).toBeLessThanOrEqual(
          over.figure.left + NUMBER_FIGURE_TOLERANCE
        );
      } else {
        expect(over.badge.bottom).toBeLessThanOrEqual(
          over.figure.top + NUMBER_FIGURE_TOLERANCE
        );
      }
    });
  }
}

const LONG_FIGURE_CASES = [
  { limit: 2000, status: "no limite", used: 2000, width: 640 },
  { limit: 2000, status: "acima do limite", used: 2500, width: 640 },
] as const;

for (const { limit, status, used, width } of LONG_FIGURE_CASES) {
  test(`com o número comprido "${used.toLocaleString("pt-BR")} de ${limit.toLocaleString("pt-BR")}" ${status}, o selo sobe para a linha de cima e o número fica embaixo, na mesma borda, a ${width} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ height: 800, width });
    await openScreen(page, {
      plans: [
        {
          ...ACTIVE,
          limits: { goals: limit, images: 5000, variants: 2000 },
          usage: { goals: used, images: 12, variants: 38 },
        },
      ],
    });
    await expect(
      page.getByRole("progressbar", {
        name: `Metas em andamento: ${used.toLocaleString("pt-BR")} de ${limit.toLocaleString("pt-BR")}, ${status}`,
      })
    ).toBeVisible();
    await expect(page.locator("[data-usage-lines] > div")).toHaveCount(3);
    const [first, , long] = await measureUsageLines(page);
    if (!(first && long?.badge)) {
      throw new Error("the lines have no box");
    }
    expect(long.badge.bottom).toBeLessThanOrEqual(
      long.figure.top + NUMBER_FIGURE_TOLERANCE
    );
    expect(long.badge.top).toBeLessThan(long.figure.top);
    expect(
      Math.abs(long.figure.right - first.figure.right)
    ).toBeLessThanOrEqual(NUMBER_FIGURE_TOLERANCE);
    expect(long.badge.right).toBeLessThanOrEqual(
      long.figure.right + NUMBER_FIGURE_TOLERANCE
    );
  });
}

test('a 320 px com "2.500 de 2.000" acima do limite, o rótulo fica numa linha e o selo e o número vão juntos para a linha de baixo, o selo antes do número, na mesma borda', async ({
  page,
}) => {
  await page.setViewportSize({ height: 800, width: 320 });
  await openScreen(page, {
    plans: [
      {
        ...ACTIVE,
        limits: { goals: 2000, images: 5000, variants: 2000 },
        usage: { goals: 2500, images: 12, variants: 38 },
      },
    ],
  });
  await expect(
    page.getByRole("progressbar", {
      name: "Metas em andamento: 2.500 de 2.000, acima do limite",
    })
  ).toBeVisible();
  const [first, , long] = await measureUsageLines(page);
  const line = page.locator("[data-usage-lines] > div").nth(2);
  const labelBox = await line
    .getByText("Metas em andamento", { exact: true })
    .boundingBox();
  if (!(first && long?.badge && labelBox)) {
    throw new Error("the lines have no box");
  }
  expect(labelBox.height).toBeLessThan(30);
  expect(labelBox.y + labelBox.height).toBeLessThanOrEqual(long.badge.top + 1);
  expect(long.badge.right).toBeLessThanOrEqual(
    long.figure.left + NUMBER_FIGURE_TOLERANCE
  );
  expect(Math.abs(long.figure.right - first.figure.right)).toBeLessThanOrEqual(
    NUMBER_FIGURE_TOLERANCE
  );
});

test("Free com o teste: plano, uso, oferta com o mensal marcado e o anual em destaque, e o preço antes do botão (AS-9, AS-11, AS-12, AS-14)", async ({
  page,
}) => {
  await openScreen(page);
  await expect(title(page)).toBeVisible();
  await expect(planTitle(page)).toHaveText("Plano Free");
  await expect(page.getByText("Você usa 38 de 50 variantes.")).toHaveCount(0);
  await expect(
    page.getByRole("progressbar", { name: "Variantes: 38 de 50" })
  ).toBeVisible();
  await expect(
    page.getByRole("progressbar", { name: "Metas em andamento: 1 de 1" })
  ).toBeVisible();
  // AS-24, D1: the store's numbers, with "e" before the last
  await expect(
    page.getByText(
      "O que a sua loja já guardou: 47 vendas, 18 produtos e 3 meses de histórico. Seus dados não são apagados."
    )
  ).toBeVisible();

  const cycle = page.getByRole("radiogroup", { name: "Cobrança" });
  await expect(cycle.getByRole("radio", { name: MONTHLY })).toBeChecked();
  await expect(cycle).toContainText("R$ 24,90 por mês");
  await expect(cycle).toContainText("2 meses grátis");
  await expect(cycle).toContainText("R$ 249,00 por ano · R$ 20,75 por mês");
  const method = page.getByRole("radiogroup", { name: "Como pagar" });
  await expect(method.getByRole("radio", { name: CARD })).toBeChecked();
  await expect(method).toContainText(
    "Você vai pagar na página segura do Asaas. O Polaris não vê o número do cartão."
  );
  await expect(terms(page)).toContainText(
    "7 dias grátis. A primeira cobrança, de R$ 24,90, é em 30/10/2026. Cancele antes e nada é cobrado."
  );
  await expect(
    page.getByRole("button", { name: "Começar os 7 dias grátis" })
  ).toBeVisible();
  // the annual price is the total, before any page
  await cycle.getByRole("radio", { name: ANNUAL }).click();
  await expect(terms(page)).toContainText("de R$ 249,00, é em 30/10/2026");
  // never "sem cartão" next to the Pro
  await expect(page.locator("main")).not.toContainText(NO_CARD_PROMISE);
  // the deadline and the legal line, each on its own line
  await expect(page.locator("main footer p")).toHaveText([
    "Você pode desistir em até 7 dias depois da primeira cobrança e receber o valor de volta.",
    "Polaris, um produto de Agência Summit, CNPJ 35.584.467/0001-00.",
  ]);
  // the Terms and the Privacy Policy are the shell's (the menu of the store, in the header), not the screen's
  await expect(page.locator("main footer").getByRole("link")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Termos de Uso" })).toHaveCount(
    0
  );
});

test("abrir a Assinatura e voltar a ela depois de olhar outra aba não lê além dos 2 da abertura: rodapé pela memória, runtime fresco (AC-2.1)", async ({
  page,
}) => {
  const calls = await openScreen(page);
  await expect(planTitle(page)).toHaveText("Plano Free");
  await expect.poll(() => calls.sessions).toBe(2);
  await openSettingsTab(page, "Formas de receber");
  await openSettingsTab(page, "Assinatura");
  await expect(planTitle(page)).toHaveText("Plano Free");
  expect(calls.sessions).toBe(2);
});

test("o CPF digitado para o Pix continua lá depois de olhar outra aba de Configurações", async ({
  page,
}) => {
  await openScreen(page);
  await page
    .getByRole("radiogroup", { name: "Como pagar" })
    .getByRole("radio", { name: PIX })
    .click();
  await page.getByLabel("CPF ou CNPJ").fill("529.982.247-25");

  await openSettingsTab(page, "Formas de receber");
  await expect(page.getByLabel("CPF ou CNPJ")).toBeHidden();
  await openSettingsTab(page, "Assinatura");

  await expect(page.getByLabel("CPF ou CNPJ")).toHaveValue("529.982.247-25");
});

test("Pix Automático: 'Começar o teste grátis' sem número de dias, nome e e-mail da conta, CPF com teclado numérico e sem telefone (AS-12 emenda, AS-13)", async ({
  page,
}) => {
  await openScreen(page);
  await page
    .getByRole("radiogroup", { name: "Como pagar" })
    .getByRole("radio", { name: PIX })
    .click();
  const start = page.getByRole("button", { name: "Começar o teste grátis" });
  await expect(start).toBeVisible();
  await expect(terms(page)).not.toContainText("7 dias");
  await expect(start).not.toContainText("7 dias");
  await expect(terms(page)).toContainText(
    "Teste grátis. A primeira cobrança, de R$ 24,90, é em 30/10/2026."
  );
  await expect(page.getByLabel("Nome", { exact: true })).toHaveValue(
    "Ana Dona"
  );
  await expect(page.getByLabel("E-mail")).toHaveValue("dona@exemplo.test");
  await expect(page.getByLabel("CPF ou CNPJ")).toHaveAttribute(
    "inputmode",
    "numeric"
  );
  await expect(page.getByLabel(PHONE)).toHaveCount(0);
  await expect(
    page.getByText(
      "Esses dados vão para o serviço de pagamento do Pix só para criar a cobrança."
    )
  ).toBeVisible();
});

test("sem o teste disponível, 'Assinar o Pro' e 'Seu teste grátis já foi usado.' (AS-12)", async ({
  page,
}) => {
  await openScreen(page, { plans: [plan({ trialAvailable: false })] });
  await expect(terms(page)).toContainText(
    "Seu teste grátis já foi usado. A primeira cobrança, de R$ 24,90, é hoje."
  );
  await expect(
    page.getByRole("button", { name: "Assinar o Pro" })
  ).toBeVisible();
  await expect(page.getByRole("button", { name: FREE_WORD })).toHaveCount(0);
});

test("cada estado tem título e linha de apoio próprios (AS-9)", async ({
  page,
}) => {
  const cases: [Plan, string, string | null][] = [
    [
      plan({
        state: "free_over_limit",
        usage: { goals: 1, images: 12, variants: 62 },
      }),
      "Plano Free",
      "Sua loja passou de um limite do plano Free. Seus dados estão guardados.",
    ],
    [
      plan({ method: "card", state: "trial_setup" }),
      "Falta autorizar o pagamento",
      "O teste começa quando o pagamento ficar pronto.",
    ],
    [
      plan({
        accessEndsAt: "2026-10-31T03:00:00.000Z",
        cycleMonths: 1,
        method: "card",
        nextCharge: { amount: "24.90", cycleMonths: 1, on: "2026-10-30" },
        state: "trialing",
      }),
      "Pro, em teste",
      "A primeira cobrança é em 30/10/2026. Cancele antes e nada é cobrado.",
    ],
    [ACTIVE, "Plano Pro", null],
    [
      { ...ACTIVE, method: null },
      "Plano Pro",
      "Próxima cobrança em 23/11/2026, R$ 24,90.",
    ],
    [
      {
        ...ACTIVE,
        nextCharge: null,
        renewalCancelled: true,
        resubscribeFrom: "2026-11-24T03:00:00.000Z",
      },
      "Pro até 23/11/2026",
      "Depois dessa data a loja volta ao Free. Seus dados ficam.",
    ],
    [
      GRACE,
      "Pagamento não confirmado",
      "Seu Pro vai até 30/10/2026. Depois a loja volta ao Free e seus dados ficam.",
    ],
  ];
  for (const [answer, heading, support] of cases) {
    // biome-ignore lint/performance/noAwaitInLoops: one case after the other, on the same page
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await openScreen(page, { plans: [answer] });
    await expect(planTitle(page)).toHaveText(heading);
    if (support === null) {
      await expect(planBlock(page)).toBeVisible();
      const sentence = planBlock(page).getByText("Próxima cobrança em");
      await expect(sentence).toHaveCount(0);
    } else {
      await expect(page.getByText(support, { exact: true })).toBeVisible();
    }
  }
  // the cancelled renewal offers no "Assinar" before its end (AS-27)
  await expect(
    page.getByRole("button", { name: SUBSCRIBE_ACTION })
  ).toHaveCount(0);
});

test("Pro ativo e renovação cancelada: como paga, o ciclo, a próxima cobrança, e quando dá para assinar de novo (AS-27)", async ({
  page,
}) => {
  await openScreen(page, { plans: [ACTIVE] });
  await expect(page.getByText("Ativo", { exact: true })).toBeVisible();
  const card = planBlock(page);
  const payment = card.locator("dl");
  await expect(payment).toHaveCount(1);
  await expect(payment).toContainText("Como paga");
  await expect(payment).toContainText("Cartão de crédito");
  await expect(payment).toContainText("Mensal");
  await expect(payment).not.toContainText("Mensal · R$");
  await expect(payment).toContainText("23/11/2026 · R$ 24,90");
  await expect(card.getByText("R$ 24,90")).toHaveCount(1);
  await expect(card.getByText("23/11/2026")).toHaveCount(1);
  await expect(card.getByText("Próxima cobrança em")).toHaveCount(0);
  await expect(page.getByRole("radiogroup")).toHaveCount(0);

  await page.unrouteAll({ behavior: "ignoreErrors" });
  await openScreen(page, {
    plans: [
      {
        ...ACTIVE,
        nextCharge: null,
        renewalCancelled: true,
        resubscribeFrom: "2026-11-24T03:00:00.000Z",
      },
    ],
  });
  await expect(page.getByText("Renovação cancelada")).toBeVisible();
  // toContainText on a locator that matches a second dl in the card fails in strict mode, so this also proves the card has exactly one
  await expect(planBlock(page).locator("dl")).toContainText("Nenhuma");
  await expect(
    page.getByText(
      "Dá para assinar de novo depois de 23/11/2026, quando este período termina."
    )
  ).toBeVisible();
});

test("Pro ativo sem forma de pagamento registrada: a frase sob o selo sem o valor, com o ciclo novo, e nenhuma sem próxima cobrança", async ({
  page,
}) => {
  const cases: [string, Plan, string | null][] = [
    [
      "sem valor",
      {
        ...ACTIVE,
        method: null,
        nextCharge: { amount: null, cycleMonths: 1, on: "2026-11-23" },
      },
      "Próxima cobrança em 23/11/2026.",
    ],
    [
      "com o ciclo novo",
      {
        ...ACTIVE,
        method: null,
        nextCharge: { amount: null, cycleMonths: 12, on: "2026-12-12" },
      },
      "Próxima cobrança em 12/12/2026, já no ciclo Anual; o valor aparece na renovação.",
    ],
    [
      "sem próxima cobrança",
      { ...ACTIVE, method: null, nextCharge: null },
      null,
    ],
  ];
  for (const [label, answer, sentence] of cases) {
    // biome-ignore lint/performance/noAwaitInLoops: one case after the other, on the same page
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await openScreen(page, { plans: [answer] });
    const card = planBlock(page);
    await expect(planTitle(page), label).toHaveText("Plano Pro");
    await expect(card.getByText("Ativo", { exact: true }), label).toBeVisible();
    await expect(card.locator("dl"), label).toHaveCount(0);
    await expect(card.getByText(REAIS_SIGN), label).toHaveCount(0);
    if (sentence === null) {
      await expect(card.getByText("Próxima cobrança"), label).toHaveCount(0);
    } else {
      await expect(
        card.getByText(sentence, { exact: true }),
        label
      ).toHaveCount(1);
      await expect(card.getByText("Próxima cobrança"), label).toHaveCount(1);
    }
  }
});

test("uso acima do limite, também no Pro: selo e barra cheia; sem limite, só o número", async ({
  page,
}) => {
  await openScreen(page, {
    plans: [
      {
        ...ACTIVE,
        limits: { goals: 3, images: null, variants: 2000 },
        usage: { goals: 4, images: 700, variants: 38 },
      },
    ],
  });
  await expect(planTitle(page)).toHaveText("Plano Pro");
  await expect(
    page.getByRole("progressbar", {
      name: "Metas em andamento: 4 de 3, acima do limite",
    })
  ).toBeVisible();
  await expect(page.getByText("acima do limite")).toHaveCount(1);
  await expect(page.getByText("sem limite")).toHaveCount(0);
  await expect(page.getByRole("progressbar")).toHaveCount(2);
});

test("a 320 px com letra de 20 px, o selo 'acima do limite' desce para baixo do rótulo, que fica inteiro, sem sobrepor a barra", async ({
  page,
}) => {
  await page.setViewportSize({ height: 640, width: 320 });
  await openScreen(page, {
    plans: [
      {
        ...ACTIVE,
        limits: { goals: 3, images: 50, variants: 2000 },
        usage: { goals: 4, images: 12, variants: 38 },
      },
    ],
  });
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "20px";
  });
  const bar = page.getByRole("progressbar", {
    name: "Metas em andamento: 4 de 3, acima do limite",
  });
  await expect(bar).toBeVisible();
  const line = page.locator("[data-usage-lines] > div").nth(2);
  const label = line.getByText("Metas em andamento", { exact: true });
  const labelBox = await label.boundingBox();
  const badgeBox = await line.getByText("acima do limite").boundingBox();
  const barBox = await bar.boundingBox();
  const lineBox = await line.boundingBox();
  if (!(labelBox && badgeBox && barBox && lineBox)) {
    throw new Error("the line has no box");
  }
  expect(await label.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true
  );
  expect(labelBox.y + labelBox.height).toBeLessThanOrEqual(badgeBox.y + 1);
  expect(badgeBox.x + badgeBox.width).toBeLessThanOrEqual(
    lineBox.x + lineBox.width + 1
  );
  const barTop = barBox.y;
  expect(barTop).toBeGreaterThanOrEqual(badgeBox.y + badgeBox.height - 1);
  expect(barTop).toBeGreaterThanOrEqual(labelBox.y + labelBox.height - 1);
});

test("reembolso pedido e não concluído: dentro das 72 h, o texto do AS-42; depois, o suporte, sem tentar novamente (E-RP)", async ({
  page,
}) => {
  const pending = {
    ...ACTIVE,
    nextCharge: null,
    refundPending: true,
    renewalCancelled: true,
  };
  await openScreen(page, {
    plans: [
      {
        ...pending,
        refund: {
          amount: "24.90",
          until: "2026-10-31T02:59:59.000Z",
          via: "app",
        },
      },
    ],
  });
  await expect(page.getByText("Reembolso pendente")).toBeVisible();
  await expect(page.getByText("Reembolso não concluído.")).toBeVisible();
  await expect(
    page.getByText(
      "Cancelamos a renovação. Nada será cobrado a mais. O prazo de desistência continua valendo até 30/10/2026, 23:59."
    )
  ).toBeVisible();

  await page.unrouteAll({ behavior: "ignoreErrors" });
  await openScreen(page, { plans: [{ ...pending, refund: null }] });
  await expect(page.getByText("Reembolso pendente")).toBeVisible();
  await expect(page.getByText("Reembolso em andamento.")).toBeVisible();
  await expect(
    page.getByText(
      "Cancelamos a renovação. Nada será cobrado a mais. Você recebe um e-mail quando o reembolso for concluído."
    )
  ).toBeVisible();
  await expect(page.getByRole("button", { name: REFUND_WORD })).toHaveCount(0);
});

const FOOTER_SUPPLIER =
  "Polaris, um produto de Agência Summit, CNPJ 35.584.467/0001-00.";
const FOOTER_RULE =
  "Você pode desistir em até 7 dias depois da primeira cobrança e receber o valor de volta.";
const IN_WINDOW = {
  amount: "24.90",
  until: "2026-10-31T02:59:59.000Z",
  via: "app",
};
const WINDOW_ENDED = { ...ACTIVE, refundWindowEndedOn: "2026-10-17" };

for (const [label, value, text] of [
  ["Pro na janela", { ...ACTIVE, refund: IN_WINDOW }, FOOTER_RULE],
  [
    "Pix na janela, pelo suporte",
    {
      ...ACTIVE,
      method: "pix_automatic",
      refund: { ...IN_WINDOW, via: "suporte" },
    },
    FOOTER_RULE,
  ],
  [
    "Pro fora da janela",
    WINDOW_ENDED,
    "O reembolso integral vale nos primeiros 7 dias depois da primeira cobrança. Esse prazo terminou em 17/10/2026.",
  ],
  [
    "renovação cancelada com a janela vencida",
    {
      ...WINDOW_ENDED,
      nextCharge: null,
      renewalCancelled: true,
      resubscribeFrom: "2026-11-24T03:00:00.000Z",
    },
    "O reembolso integral vale nos primeiros 7 dias depois da primeira cobrança. Esse prazo terminou em 17/10/2026.",
  ],
  [
    "reembolso não concluído",
    {
      ...ACTIVE,
      nextCharge: null,
      refund: IN_WINDOW,
      refundPending: true,
      renewalCancelled: true,
    },
    null,
  ],
  ["carência", { ...GRACE, refundWindowEndedOn: "2026-10-17" }, null],
  ["Pro sem a data do servidor", ACTIVE, null],
] as const) {
  test(`rodapé, ${label}: a frase dos 7 dias só onde é verdadeira, o fornecedor e os Termos sempre (AS-14 Emenda 2, AS-30)`, async ({
    page,
  }) => {
    await openScreen(page, { plans: [value] });
    const footer = page.locator("main footer");
    await expect(footer.locator("p")).toHaveText(
      text === null ? [FOOTER_SUPPLIER] : [text, FOOTER_SUPPLIER]
    );
    if (text !== FOOTER_RULE) {
      await expect(page.locator("main")).not.toContainText(
        "Você pode desistir"
      );
    }
    // the Terms and the Privacy Policy stay the shell's (the menu of the store) in every state: none on the screen
    await expect(page.getByRole("link", { name: "Termos de Uso" })).toHaveCount(
      0
    );
    await expect(
      page.getByRole("link", { name: "Política de Privacidade" })
    ).toHaveCount(0);
  });
}

test("cartão: um clique duplo abre um checkout só, o botão espera desligado e leva à página do provedor (AS-15, AS-18)", async ({
  page,
}) => {
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const calls = await openScreen(page, {
    checkouts: [
      async (route) => {
        await held;
        await route.fulfill(
          rpc({ handoff: { kind: "redirect", url: CARD_PAGE } })
        );
      },
    ],
  });
  const start = page.getByRole("button", { name: "Começar os 7 dias grátis" });
  await start.dblclick();
  await expect(page.getByRole("button", { name: "Abrindo…" })).toBeDisabled();
  await expect.poll(() => calls.checkouts.length).toBe(1);
  expect(calls.checkouts[0]).toEqual({
    cycleMonths: 1,
    method: "card",
    organizationId: ORGANIZATION.id,
    trial: true,
  });
  release();
  await page.waitForURL(CARD_PAGE);
  expect(calls.checkouts).toHaveLength(1);
});

test("volta do cartão: 'Confirmando o pagamento…', relê a cada 5 s e mostra o teste quando o fato chega (AS-15)", async ({
  page,
}) => {
  const calls = await openScreen(page, {
    path: "/subscription?retorno=concluida",
    plans: [
      plan({ method: "card", state: "trial_setup" }),
      plan({
        accessEndsAt: "2026-10-31T03:00:00.000Z",
        cycleMonths: 1,
        method: "card",
        nextCharge: { amount: "24.90", cycleMonths: 1, on: "2026-10-30" },
        state: "trialing",
      }),
    ],
  });
  await expect(page.getByText("Confirmando o pagamento…")).toBeVisible();
  await expect(page.getByRole("radiogroup")).toHaveCount(0);
  // the confirmation comes above the plan's card, which keeps its title; no "Atualizar" while it reads by itself
  const confirming = await page
    .getByText("Confirmando o pagamento…")
    .boundingBox();
  const planCard = await planTitle(page).boundingBox();
  expect(confirming?.y).toBeLessThan(planCard?.y ?? 0);
  await expect(planTitle(page)).toHaveText("Falta autorizar o pagamento");
  await expect(page.getByRole("button", { name: "Atualizar" })).toHaveCount(0);
  await expect(planTitle(page)).toHaveText("Pro, em teste", {
    timeout: 12_000,
  });
  expect(calls.reads).toBe(2);
  await expect(page.getByText("Confirmando o pagamento…")).toHaveCount(0);
});

test("o fato que não chega em 2 minutos: a releitura para e a tela oferece 'Atualizar' (T-1)", async ({
  page,
}) => {
  await page.clock.install({ time: NOW });
  const calls = await openScreen(page, {
    path: "/subscription?retorno=concluida",
    plans: [plan({ method: "card", state: "trial_setup" })],
  });
  await expect(page.getByText("Confirmando o pagamento…")).toBeVisible();
  await page.clock.runFor(125_000);
  await expect(
    page.getByText(
      "Ainda não recebemos a confirmação. Ela pode demorar alguns minutos."
    )
  ).toBeVisible();
  const { reads } = calls;
  // read again while it waited (the fake clock runs the timers faster than the answers come)
  expect(reads).toBeGreaterThan(1);
  await page.clock.runFor(30_000);
  expect(calls.reads).toBe(reads);
  await page.getByRole("button", { name: "Atualizar" }).click();
  await expect.poll(() => calls.reads).toBe(reads + 1);
});

test("a volta 'concluida' numa loja que segue Free: depois dos 2 minutos a oferta volta (aba antiga ou favorito)", async ({
  page,
}) => {
  await page.clock.install({ time: NOW });
  const calls = await openScreen(page, {
    path: "/subscription?retorno=concluida",
  });
  await expect(page.getByText("Confirmando o pagamento…")).toBeVisible();
  await expect(page.getByRole("radiogroup")).toHaveCount(0);
  await page.clock.runFor(125_000);
  await expect(
    page.getByRole("button", { name: "Começar os 7 dias grátis" })
  ).toBeVisible();
  await expect(page.getByText("Confirmando o pagamento…")).toHaveCount(0);
  // the offer is not alone: the person may have paid, and is told not to pay twice
  const unconfirmed = page.getByText(
    "Ainda não recebemos a confirmação do pagamento. Se você concluiu na página do Asaas, não assine de novo: avisamos por e-mail quando confirmar. Se desistiu lá, pode começar de novo aqui."
  );
  await expect(unconfirmed).toBeVisible();
  const notice = await unconfirmed.boundingBox();
  const offer = await page
    .getByRole("radiogroup", { name: "Cobrança" })
    .boundingBox();
  expect(notice?.y).toBeLessThan(offer?.y ?? 0);
  const { reads } = calls;
  await page.clock.runFor(30_000);
  expect(calls.reads).toBe(reads);
});

test("depois do aviso da volta sem o fato, 'Escolher outra forma' depois do Pix devolve a oferta (não a confirmação)", async ({
  page,
}) => {
  await page.clock.install({ time: NOW });
  await openScreen(page, {
    checkouts: [
      (route) =>
        route.fulfill(
          rpc({
            handoff: {
              emv: PIX_CODE,
              kind: "pix_authorization",
              url: PIX_PAGE,
            },
          })
        ),
    ],
    path: "/subscription?retorno=concluida",
    plans: [plan()],
  });
  await expect(page.getByText("Confirmando o pagamento…")).toBeVisible();
  await page.clock.runFor(125_000);
  await page
    .getByRole("radiogroup", { name: "Como pagar" })
    .getByRole("radio", { name: PIX })
    .click();
  await page.getByLabel("CPF ou CNPJ").fill("529.982.247-25");
  await page.getByRole("button", { name: "Começar o teste grátis" }).click();
  await expect(page.getByLabel("Código Pix (copia e cola)")).toBeVisible();
  await page
    .getByRole("button", { name: "Escolher outra forma de pagamento" })
    .click();
  await expect(
    page.getByRole("radiogroup", { name: "Cobrança" })
  ).toBeVisible();
  await expect(page.getByText("Confirmando o pagamento…")).toHaveCount(0);
});

test("volta do cartão cancelada ou expirada: nada foi cobrado e o teste continua disponível (AS-15, RN:6)", async ({
  page,
}) => {
  for (const back of ["cancelada", "expirada"]) {
    // biome-ignore lint/performance/noAwaitInLoops: one case after the other, on the same page
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await openScreen(page, { path: `/subscription?retorno=${back}` });
    await expect(
      page.getByText(
        "O pagamento não foi feito e nada foi cobrado. Seu teste grátis continua disponível."
      )
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Começar os 7 dias grátis" })
    ).toBeVisible();
  }
});

test("a volta antiga na raiz (/?assinatura=) leva à Assinatura com o mesmo retorno", async ({
  page,
}) => {
  await openScreen(page, { path: "/?assinatura=concluida" });
  await page.waitForURL("**/configuracoes?aba=assinatura&retorno=concluida");
  await expect(title(page)).toBeVisible();
});

test("Pix: documento inválido não sai; válido manda só os dígitos, mostra o código, a página e passa ao teste quando o banco aprova (AS-16)", async ({
  page,
}) => {
  const calls = await openScreen(page, {
    checkouts: [
      (route) =>
        route.fulfill(
          rpc({
            handoff: {
              emv: PIX_CODE,
              kind: "pix_authorization",
              url: PIX_PAGE,
            },
          })
        ),
    ],
    plans: [
      plan(),
      plan({ method: "pix_automatic", state: "trial_setup" }),
      plan({ method: "pix_automatic", state: "trial_setup" }),
      plan({
        accessEndsAt: "2026-10-31T03:00:00.000Z",
        cycleMonths: 1,
        method: "pix_automatic",
        nextCharge: { amount: "24.90", cycleMonths: 1, on: "2026-10-30" },
        state: "trialing",
      }),
    ],
  });
  await page
    .getByRole("radiogroup", { name: "Como pagar" })
    .getByRole("radio", { name: PIX })
    .click();
  await page.getByLabel("CPF ou CNPJ").fill("111.111.111-11");
  await page.getByRole("button", { name: "Começar o teste grátis" }).click();
  await expect(page.getByText("Informe um CPF ou CNPJ válido.")).toBeVisible();
  await expect(page.getByLabel("CPF ou CNPJ")).toBeFocused();
  // the error right under the field, the help after it
  const taxError = await page
    .getByText("Informe um CPF ou CNPJ válido.")
    .boundingBox();
  const taxHelp = await page
    .getByText("O banco pede o documento")
    .boundingBox();
  expect(taxError?.y).toBeLessThan(taxHelp?.y ?? 0);
  expect(calls.checkouts).toHaveLength(0);

  await page.getByLabel("CPF ou CNPJ").fill("529.982.247-25");
  await page.getByRole("button", { name: "Começar o teste grátis" }).click();
  await expect.poll(() => calls.checkouts.length).toBe(1);
  expect(calls.checkouts[0]).toEqual({
    cycleMonths: 1,
    method: "pix_automatic",
    organizationId: ORGANIZATION.id,
    payer: {
      email: "dona@exemplo.test",
      name: "Ana Dona",
      taxId: "52998224725",
    },
    trial: true,
  });
  await expect(
    page.getByText("Aguardando a aprovação no app do banco")
  ).toBeVisible();
  await expect(page.getByLabel("Código Pix (copia e cola)")).toHaveValue(
    PIX_CODE
  );
  await expect(
    page.getByRole("link", { name: "Abrir a página de pagamento" })
  ).toHaveAttribute("href", PIX_PAGE);
  await expect(
    page.getByText("gerar o código não inicia o teste")
  ).toBeVisible();
  await expect(planTitle(page)).toHaveText("Pro, em teste", {
    timeout: 20_000,
  });
  await expect(page.getByLabel("Código Pix (copia e cola)")).toHaveCount(0);
});

test("Pix: 'Copiar' copia o código inteiro, e o campo mostra o mesmo valor", async ({
  browserName,
  context,
  page,
}) => {
  test.skip(
    browserName !== "chromium",
    "only Chromium lets a test read the clipboard"
  );
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const waiting = plan({ method: "pix_automatic", state: "trial_setup" });
  await openScreen(page, {
    checkouts: [
      (route) =>
        route.fulfill(
          rpc({
            handoff: {
              emv: PIX_CODE,
              kind: "pix_authorization",
              url: PIX_PAGE,
            },
          })
        ),
    ],
    plans: [plan(), waiting],
  });
  await page
    .getByRole("radiogroup", { name: "Como pagar" })
    .getByRole("radio", { name: PIX })
    .click();
  await page.getByLabel("CPF ou CNPJ").fill("529.982.247-25");
  await page.getByRole("button", { name: "Começar o teste grátis" }).click();
  await expect(page.getByLabel("Código Pix (copia e cola)")).toHaveValue(
    PIX_CODE
  );
  await page.getByRole("button", { name: "Copiar", exact: true }).click();
  await expect(page.getByText("Código copiado.")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    PIX_CODE
  );
});

test("cada recusa do checkout tem texto próprio, e 'Atualizar' quando o plano pode ter mudado (AS-17)", async ({
  page,
}) => {
  const reasons: [string, number, Record<string, unknown>, string][] = [
    [
      "CONFLICT",
      409,
      { reason: "already_subscribed" },
      "Sua loja já tem o Pro.",
    ],
    [
      "CONFLICT",
      409,
      { reason: "checkout_in_progress" },
      "Outro pedido de assinatura com esse documento está em andamento.",
    ],
    [
      "CONFLICT",
      409,
      { reason: "checkout_pending_confirmation" },
      "Seu pagamento anterior ainda está sendo confirmado.",
    ],
    [
      "BAD_REQUEST",
      400,
      { reason: "cycle_not_offered" },
      "Essa cobrança não está mais disponível.",
    ],
    [
      "CONFLICT",
      409,
      { reason: "payer_not_accepted" },
      "Confira o nome, o CPF ou CNPJ e o e-mail",
    ],
    [
      "CONFLICT",
      409,
      { reason: "renewal_cancelled_until", until: "2026-11-24T03:00:00.000Z" },
      "Você cancelou a renovação. Dá para assinar de novo depois de 23/11/2026.",
    ],
    [
      "CONFLICT",
      409,
      { reason: "trial_already_used" },
      "Seu teste grátis já foi usado. Atualize para assinar sem o teste.",
    ],
    [
      "CONFLICT",
      409,
      { reason: "trial_in_progress" },
      "Seu teste grátis já está em andamento em outra loja.",
    ],
    [
      "SERVICE_UNAVAILABLE",
      503,
      { reason: "billing_provider_unavailable" },
      "Não deu para confirmar se a página de pagamento foi aberta. Nada foi cobrado: toque em Atualizar e tente novamente.",
    ],
    [
      "SERVICE_UNAVAILABLE",
      503,
      { reason: "previous_checkout_unverified" },
      "Não deu para confirmar se o pagamento que você começou antes foi aprovado. Toque em Atualizar: se foi, a assinatura aparece aqui. Se não, tente novamente.",
    ],
    [
      "SERVICE_UNAVAILABLE",
      503,
      { reason: "previous_renewal_cancel_unverified" },
      "A assinatura nova não começou. Não deu para confirmar o encerramento da anterior: toque em Atualizar para ver o plano antes de tentar novamente.",
    ],
    [
      "SERVICE_UNAVAILABLE",
      503,
      { reason: "billing_not_configured" },
      "A assinatura pelo app não está disponível agora. Nada foi cobrado. Tente mais tarde.",
    ],
    [
      "CONFLICT",
      409,
      { reason: "command_in_progress" },
      "Já tem um pedido desta loja em andamento. Espere alguns segundos e tente novamente.",
    ],
    [
      "CONFLICT",
      409,
      { reason: "billing_command_rate_limited" },
      "Muitas tentativas seguidas. Espere um pouco e tente novamente.",
    ],
  ];
  let index = 0;
  await openScreen(page, {
    checkouts: [
      (route) => {
        const answer = reasons[index];
        return answer
          ? route.fulfill(refusal(answer[0], answer[1], answer[2]))
          : route.abort("internetdisconnected");
      },
    ],
  });
  const start = page.getByRole("button", { name: "Começar os 7 dias grátis" });
  const seen = new Set<string>();
  for (const [, , data, text] of reasons) {
    // biome-ignore lint/performance/noAwaitInLoops: one case after the other, on the same page
    await start.click();
    const alert = page.getByRole("alert");
    await expect(alert).toContainText(text);
    seen.add((await alert.textContent()) ?? "");
    const reread = [
      "already_subscribed",
      "billing_provider_unavailable",
      "checkout_pending_confirmation",
      "cycle_not_offered",
      "previous_checkout_unverified",
      "previous_renewal_cancel_unverified",
      "renewal_cancelled_until",
      "trial_already_used",
      "trial_in_progress",
    ].includes(String(data.reason));
    await expect(alert.getByRole("button", { name: "Atualizar" })).toHaveCount(
      reread ? 1 : 0
    );
    index += 1;
  }
  expect(seen.size).toBe(reasons.length);
});

test("sem conexão a tela diz 'Sem conexão' e não mostra o plano de antes; com a volta, lê de novo (AS-8)", async ({
  page,
}) => {
  const calls = await openScreen(page, { plans: [ACTIVE] });
  await expect(planTitle(page)).toHaveText("Plano Pro");
  await page.context().setOffline(true);
  await expect(page.getByText("Sem conexão.")).toBeVisible();
  // hidden, not taken away (what was typed in the offer stays): nothing of the plan is seen nor read
  await expect(planTitle(page)).toBeHidden();
  await expect(page.getByText("Próxima cobrança")).toBeHidden();
  const before = calls.reads;
  await page.context().setOffline(false);
  await expect(planTitle(page)).toHaveText("Plano Pro");
  await expect.poll(() => calls.reads).toBeGreaterThan(before);
  await expect(
    page.getByText("Próxima cobrança", { exact: true })
  ).toBeVisible();

  // in grace, the card of the plan says it, with no notice at the top, and goes with the plan offline
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await openScreen(page, { plans: [GRACE] });
  await expect(planTitle(page)).toHaveText("Pagamento não confirmado");
  await expect(page.locator("[data-grace-notice]")).toHaveCount(0);
  await page.context().setOffline(true);
  await expect(page.getByText("Sem conexão.")).toBeVisible();
  await expect(page.locator("[data-grace-notice]")).toHaveCount(0);
  await expect(planTitle(page)).toBeHidden();
});

test("sem conexão, o que foi digitado na oferta fica; com a volta, está lá", async ({
  page,
}) => {
  await openScreen(page);
  await page
    .getByRole("radiogroup", { name: "Como pagar" })
    .getByRole("radio", { name: PIX })
    .click();
  await page.getByLabel("CPF ou CNPJ").fill("529.982.247-25");
  await page.context().setOffline(true);
  await expect(page.getByText("Sem conexão.")).toBeVisible();
  await expect(
    page.getByText(
      "Esta tela precisa de conexão. O que você digitou fica aqui enquanto esta página estiver aberta."
    )
  ).toBeVisible();
  await expect(page.getByLabel("CPF ou CNPJ")).toBeHidden();
  await page.context().setOffline(false);
  await expect(page.getByLabel("CPF ou CNPJ")).toHaveValue("529.982.247-25");
});

test("a leitura que falha diz o motivo e oferece 'Tentar novamente'; sem a capacidade, nem pede", async ({
  page,
}) => {
  const failure = (route: Route) =>
    route.fulfill(refusal("INTERNAL_SERVER_ERROR", 500, undefined));
  const calls = await openScreen(page, {
    plans: [failure, failure, failure, plan()],
  });
  const alert = page.getByRole("alert");
  // three tries (the wait between them is ~1.5 s and ~4 s) before the screen gives up
  await expect(alert).toContainText("A assinatura não carregou.", {
    timeout: 15_000,
  });
  await expect(alert).toContainText(
    "O Polaris não respondeu. Nada mudou no seu plano."
  );
  expect(calls.reads).toBe(3);
  await alert.getByRole("button", { name: "Tentar novamente" }).click();
  await expect(planTitle(page)).toHaveText("Plano Free");
  expect(calls.reads).toBe(4);

  await page.unrouteAll({ behavior: "ignoreErrors" });
  const other = await openScreen(page, { role: "cashier" });
  await expect(
    page.getByText("Só o dono da loja pode ver e mudar a assinatura.")
  ).toBeVisible();
  await expect(page.getByRole("button")).not.toContainText(["Começar"]);
  expect(other.reads).toBe(0);
});

for (const width of [360, 1280]) {
  test(`oferta, a ${width} px: "Começar os 7 dias grátis" tem a altura da ação principal (36 no mouse, 44 no toque)`, async ({
    page,
  }) => {
    await page.setViewportSize({ height: 800, width });
    await openScreen(page);
    const start = page.getByRole("button", {
      name: "Começar os 7 dias grátis",
    });
    await expect(start).toBeVisible();
    const box = await start.boundingBox();
    expect(box).not.toBeNull();
    const touch = await page.evaluate(
      (viewport) => matchMedia("(pointer: coarse)").matches || viewport < 760,
      width
    );
    expect(box?.height).toBe(touch ? 44 : 36);
  });
}

test("menu: 'Assinatura' é aba de Configurações, no desktop e no celular; some sem a flag e para quem não é dono (AS-10, AS-19)", async ({
  page,
}) => {
  await page.setViewportSize({ height: 800, width: 1280 });
  await openScreen(page, { path: "/subscription", plans: [plan()] });
  const nav = page.getByRole("navigation", { name: "Principal" });
  // the old address opens the tab; the menu marks Configurações (map of navigation, § 1 and § 6)
  await page.waitForURL("**/configuracoes?aba=assinatura");
  await expect(
    nav.getByRole("link", { exact: true, name: "Configurações" })
  ).toHaveAttribute("aria-current", "page");
  await expect(nav.getByRole("link", { name: "Assinatura" })).toHaveCount(0);
  const tabs = page.getByRole("tablist", { name: "Configurações da loja" });
  await expect(
    tabs.getByRole("tab", { exact: true, name: "Assinatura" })
  ).toHaveAttribute("aria-selected", "true");
  await expect(title(page)).toBeVisible();

  await page.setViewportSize({ height: 740, width: 360 });
  await page.goto("/");
  // "Mais", then Configurações, then the tab
  await page.getByRole("button", { name: "Mais" }).click();
  await page.getByRole("link", { name: "Configurações" }).click();
  await page.waitForURL("**/configuracoes");
  // below 760 px Configurações opens as the list of its screens, and the screen has "Voltar" to it
  await expect(tabs).toHaveCount(0);
  await page.getByRole("link", { exact: true, name: "Assinatura" }).click();
  await expect(title(page)).toBeVisible();
  await expect(backToList(page)).toBeVisible();

  for (const options of [
    { billingSelfService: false },
    { role: "cashier" },
  ] satisfies ScreenOptions[]) {
    // biome-ignore lint/performance/noAwaitInLoops: one case after the other, on the same page
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await page.setViewportSize({ height: 800, width: 1280 });
    await openScreen(page, { ...options, path: "/configuracoes" });
    await expect(
      tabs.getByRole("tab", { exact: true, name: "Catálogo público" })
    ).toBeVisible();
    await expect(
      tabs.getByRole("tab", { exact: true, name: "Assinatura" })
    ).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Assinatura" })).toHaveCount(0);
  }
});

test("carência: o aviso do topo nas telas do dono fora da Assinatura, com os dias contados e o caminho até ela (AS-35)", async ({
  page,
}) => {
  const days: [string, string][] = [
    ["2026-10-23T15:00:00.000Z", "(7 dias)"],
    ["2026-10-29T15:00:00.000Z", "(1 dia)"],
    ["2026-10-30T22:00:00.000Z", "(último dia)"],
  ];
  for (const [now, left] of days) {
    // biome-ignore lint/performance/noAwaitInLoops: one case after the other, on the same page
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await page.clock.setFixedTime(new Date(now));
    await page.evaluate(() => sessionStorage.clear()).catch(() => undefined);
    await openScreen(page, { path: "/expenses", plans: [GRACE] });
    const notice = page.locator("[data-grace-notice]");
    await expect(notice).toContainText(
      "O último pagamento não foi confirmado."
    );
    await expect(notice).toContainText(
      `Seu Pro vai até 30/10/2026 ${left}; depois a loja volta ao Free e seus dados ficam.`
    );
    await expect(
      notice.getByRole("link", { name: "Abrir Assinatura" })
    ).toHaveAttribute("href", "/configuracoes?aba=assinatura");
  }
  // day 8: the server says Free, and there is no notice
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await page.evaluate(() => sessionStorage.clear());
  await openScreen(page, { path: "/expenses", plans: [plan()] });
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.locator("[data-grace-notice]")).toHaveCount(0);

  // on the Assinatura itself there is no notice: the card of the plan says it
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await page.evaluate(() => sessionStorage.clear());
  await page.clock.setFixedTime(NOW);
  await openScreen(page, { plans: [GRACE] });
  await expect(planTitle(page)).toHaveText("Pagamento não confirmado");
  await expect(
    planBlock(page).getByText(
      "Seu Pro vai até 30/10/2026. Depois a loja volta ao Free e seus dados ficam."
    )
  ).toBeVisible();
  await expect(
    planBlock(page).getByText("7 dias", { exact: true })
  ).toBeVisible();
  await expect(page.locator("[data-grace-notice]")).toHaveCount(0);
});

test("carência: Abrir Assinatura pelo teclado abre dentro do app, com o foco no conteúdo; ao voltar, o aviso está lá", async ({
  page,
}) => {
  await openScreen(page, { path: "/expenses", plans: [GRACE] });
  const notice = page.locator("[data-grace-notice]");
  const link = notice.getByRole("link", { name: "Abrir Assinatura" });
  await link.focus();
  // a load of the page would drop the mark
  await page.evaluate(() => {
    document.documentElement.dataset.samePage = "";
  });
  await page.keyboard.press("Enter");
  await expect(planTitle(page)).toHaveText("Pagamento não confirmado");
  await expect(page).toHaveURL(SUBSCRIPTION_URL);
  await expect(page.locator("#conteudo")).toBeFocused();
  await expect(page.locator("html[data-same-page]")).toHaveCount(1);
  await expect(notice).toHaveCount(0);

  await page.goBack();
  await expect(link).toBeVisible();
});

test("carência: a leitura que falha é tentada de novo cada vez mais devagar, não a cada minuto", async ({
  page,
}) => {
  await page.clock.install({ time: NOW });
  const calls = await openScreen(page, {
    path: "/expenses",
    plans: [
      (route) =>
        route.fulfill(
          refusal("INTERNAL_SERVER_ERROR", 500, { reason: "plan_unreadable" })
        ),
    ],
  });
  await expect.poll(() => calls.reads).toBe(1);
  for (let minute = 0; minute < 12; minute += 1) {
    // biome-ignore lint/performance/noAwaitInLoops: the minutes pass one after the other
    await page.clock.runFor(60_000);
  }
  // a 500 with a reason of its own is not transient, so the shared read makes one call and does not try again; each wait doubles from the minute that started the read: reads at minutes 0, 1, 3 and 7 (one per minute would be 13)
  expect(calls.reads).toBe(4);
  await expect(page.locator("[data-grace-notice]")).toHaveCount(0);
});

test("o aviso de carência não aparece para quem não é dono nem com a flag desligada", async ({
  page,
}) => {
  for (const options of [
    { billingSelfService: false },
    { role: "cashier" },
  ] satisfies ScreenOptions[]) {
    // biome-ignore lint/performance/noAwaitInLoops: one case after the other, on the same page
    await page.unrouteAll({ behavior: "ignoreErrors" });
    const calls = await openScreen(page, {
      ...options,
      path: "/expenses",
      plans: [GRACE],
    });
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.locator("[data-grace-notice]")).toHaveCount(0);
    expect(calls.reads).toBe(0);
  }
});

const SWAP_WIDTHS = [320, 360, 1280];
/** At or above this, a shift that moves something other than the version line fails the swap. */
const OTHER_SHIFT_CEILING = 0.01;
const POSITION_TOLERANCE_PX = 1;

interface Shift {
  movedOther: boolean;
  value: number;
}

/** Records every layout shift and whether it moved anything besides the version line that the screen keeps below its content; a shift with no source, or whose node is gone, counts as moving something else. */
async function watchShifts(page: Page) {
  await page.addInitScript(() => {
    const shifts: { movedOther: boolean; value: number }[] = [];
    Reflect.set(window, "polarisShifts", shifts);
    const record = (
      entries: {
        hadRecentInput: boolean;
        sources: { node: Node | null }[];
        value: number;
      }[]
    ) => {
      for (const entry of entries) {
        if (entry.hadRecentInput) {
          continue;
        }
        const onlyVersion =
          entry.sources.length > 0 &&
          entry.sources.every(({ node }) => {
            const element =
              node instanceof Element ? node : node?.parentElement;
            return Boolean(element?.closest("#versao-do-app"));
          });
        shifts.push({ movedOther: !onlyVersion, value: entry.value });
      }
    };
    const observer = new PerformanceObserver((list) => {
      record(list.getEntries() as unknown as Parameters<typeof record>[0]);
    });
    Reflect.set(window, "polarisFlushShifts", () => {
      record(observer.takeRecords() as unknown as Parameters<typeof record>[0]);
    });
    observer.observe({ buffered: true, type: "layout-shift" });
  });
}

for (const width of SWAP_WIDTHS) {
  test(`troca do esqueleto pelo plano Free, a ${width} px: o topo do cartão e o que está acima ficam no lugar, e só a linha de versão pode andar`, async ({
    page,
  }) => {
    await page.setViewportSize({ height: 800, width });
    await watchShifts(page);
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await openScreen(page, {
      plans: [
        async (route) => {
          await held;
          await route.fulfill(rpc(plan()));
        },
      ],
    });
    const skeleton = page
      .getByRole("status")
      .filter({ hasText: "Carregando a assinatura…" });
    await expect(skeleton).toBeVisible();
    const heading = page.getByRole("heading", { level: 1 });
    const top = async (locator: ReturnType<Page["locator"]>) => {
      const box = await locator.boundingBox();
      expect(box).not.toBeNull();
      return box?.y ?? Number.NaN;
    };
    const before = {
      card: await top(skeleton),
      heading: await top(heading),
    };
    await page.evaluate(() => {
      (Reflect.get(window, "polarisFlushShifts") as () => void)();
      (Reflect.get(window, "polarisShifts") as Shift[]).length = 0;
    });
    release();
    await expect(planTitle(page)).toBeVisible();
    await expect(skeleton).toHaveCount(0);
    await expect(page.locator("main footer")).toBeVisible();
    await expect(
      page.locator('[aria-labelledby="subscription-offer-title"]')
    ).toBeVisible();
    const after = {
      card: await top(planBlock(page)),
      heading: await top(heading),
    };
    const shifts = await page.evaluate(async () => {
      await new Promise<void>((done) => {
        requestAnimationFrame(() => requestAnimationFrame(() => done()));
      });
      (Reflect.get(window, "polarisFlushShifts") as () => void)();
      return Reflect.get(window, "polarisShifts") as Shift[];
    });
    const total = shifts.reduce((sum, { value }) => sum + value, 0);
    const others = shifts
      .filter(({ movedOther }) => movedOther)
      .reduce((sum, { value }) => sum + value, 0);
    test.info().annotations.push({
      description: `CLS ${total.toFixed(4)}, fora a linha de versão ${others.toFixed(4)}`,
      type: `troca a ${width} px`,
    });
    expect(Math.abs(after.heading - before.heading)).toBeLessThanOrEqual(
      POSITION_TOLERANCE_PX
    );
    expect(Math.abs(after.card - before.card)).toBeLessThanOrEqual(
      POSITION_TOLERANCE_PX
    );
    expect(others).toBeLessThan(OTHER_SHIFT_CEILING);
  });
}

/// <reference lib="dom" />
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { serveHealth, WORKER_MARK } from "./worker-mark";

/**
 * "Abrir Assinatura" of the notice of grace, followed from another tab of Configurações: the screen is the same one
 * and stays drawn, so only the tab changes. The API is answered by the test.
 */
const NOW = new Date("2026-10-23T15:00:00.000Z");
const DAY_MS = 86_400_000;
const SUBSCRIPTION_URL = /\/configuracoes\?aba=assinatura$/;

const GRACE = {
  accessEndsAt: new Date(NOW.getTime() + 7 * DAY_MS).toISOString(),
  cycleMonths: 1,
  kept: { historyMonths: 3, products: 18, sales: 47 },
  limits: { goals: 1, images: 50, variants: 50 },
  method: "card",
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
  state: "grace",
  trialAvailable: false,
  usage: { goals: 1, images: 12, variants: 38 },
};

const rpc = (json: unknown) => ({
  body: JSON.stringify({ json, meta: [] }),
  contentType: "application/json",
  headers: { ...WORKER_MARK },
});

const ANSWERS: Readonly<Record<string, unknown>> = {
  "billing/readPlan": GRACE,
  "organization/listMine": {
    billingSelfService: true,
    organizations: [
      {
        id: "0199c2d0-0000-7000-8000-00000000a001",
        name: "Loja do teste",
        role: "owner",
        timezone: "America/Sao_Paulo",
      },
    ],
  },
  "paymentProfile/list": { profiles: [] },
};

async function open(page: Page, path: string) {
  await page.route("**/api/auth/get-session", (route) =>
    route.fulfill({
      body: JSON.stringify({
        session: { id: "s" },
        user: { email: "dona@exemplo.test", id: "u", name: "Ana Dona" },
      }),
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
    const answer = ANSWERS[procedure];
    return answer
      ? route.fulfill(rpc(answer))
      : route.abort("internetdisconnected");
  });
  await page.goto(path);
}

test("carência, em outra aba de Configurações: Abrir Assinatura troca a aba na mesma tela, tira o aviso e põe o foco no conteúdo", async ({
  page,
}) => {
  await page.clock.setFixedTime(NOW);
  await open(page, "/configuracoes?aba=formas-de-receber");
  const notice = page.locator("[data-grace-notice]");
  const link = notice.getByRole("link", { name: "Abrir Assinatura" });
  await expect(link).toBeVisible();
  // a load of the page or a screen drawn again would drop the mark
  await page
    .getByRole("heading", { level: 1, name: "Configurações" })
    .evaluate((heading) => {
      heading.dataset.sameScreen = "";
    });

  await link.click();

  await expect(page.locator("#subscription-plan-title")).toHaveText(
    "Pagamento não confirmado"
  );
  await expect(page).toHaveURL(SUBSCRIPTION_URL);
  await expect(notice).toHaveCount(0);
  await expect(page.locator("#conteudo")).toBeFocused();
  await expect(page.locator("h1[data-same-screen]")).toHaveCount(1);
});

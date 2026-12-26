/// <reference lib="dom" />

import { expect, test } from "@playwright/test";
import {
  CARD,
  card,
  chain,
  chainRow,
  choosePreset,
  chooseRange,
  expectPreset,
  FakeReportServer,
  periodButton,
  search,
} from "./dashboard/shared";
import { serve } from "./shell-server";
import { WORKER_MARK } from "./worker-mark";

/**
 * "Ver despesas" loads Despesas as another page, so what brings the Resultado back to its period on "voltar" is the
 * address alone. The app is the real shell (router and both screens), over the server of the shell specs and the
 * figures of the dashboard lab.
 */
const CHOICES = [
  {
    address: { ate: null, de: null, periodo: "mes-passado" },
    choose: (page: Parameters<typeof choosePreset>[0]) =>
      choosePreset(page, "Mês passado"),
    name: "um atalho (Mês passado)",
    period: { from: "2026-09-01", to: "2026-09-30" },
    pill: "Período: 01/09 a 30/09, editar",
    preset: "Mês passado",
    // September of the fixture; October, the current month, has R$ 150,00
    sales: "R$ 100,00",
  },
  {
    address: { ate: "2026-09-20", de: "2026-09-05", periodo: null },
    choose: (page: Parameters<typeof chooseRange>[0]) =>
      chooseRange(page, "2026-09-05", "2026-09-20"),
    name: "um intervalo de outro mês",
    period: { from: "2026-09-05", to: "2026-09-20" },
    pill: "Período: 05/09 a 20/09, editar",
    preset: "Período",
    sales: "R$ 100,00",
  },
] as const;

for (const choice of CHOICES) {
  test(`Ver despesas e o voltar do navegador reabrem o Resultado no mesmo período: ${choice.name}`, async ({
    page,
  }) => {
    const server = new FakeReportServer();
    await page.clock.setFixedTime(new Date(server.now));
    await serve(page);
    // registered after `serve`, which cuts every other /rpc: the latest route wins
    await page.route("**/rpc/{report,goal}/**", async (route) => {
      const procedure = new URL(route.request().url()).pathname.replace(
        "/rpc/",
        ""
      );
      const body = route.request().postDataJSON() as {
        json?: Record<string, unknown>;
      };
      const answer = await server.handle(procedure, body.json ?? {});
      await route.fulfill({
        body: JSON.stringify(answer.body),
        contentType: "application/json",
        headers: { ...WORKER_MARK },
        status: answer.status,
      });
    });

    const expectChosenPeriod = async () => {
      await expect(periodButton(page)).toHaveAccessibleName(choice.pill);
      await expect(card(page, CARD.netSales)).toContainText(choice.sales);
      await expect(chainRow(page, "Vendas brutas")).toContainText(choice.sales);
      expect(server.periods.at(-1)).toEqual(choice.period);
      expect({
        ate: search(page).get("ate"),
        de: search(page).get("de"),
        periodo: search(page).get("periodo"),
      }).toEqual(choice.address);
      await expectPreset(page, choice.preset);
    };

    await page.goto("/dashboard");
    await expect(chainRow(page, "Vendas brutas")).toContainText("R$ 150,00");
    await choice.choose(page);
    await expectChosenPeriod();

    await chain(page).getByRole("link", { name: "Ver despesas" }).click();
    await expect(
      page.getByRole("heading", { level: 1, name: "Despesas" })
    ).toBeVisible();
    expect(new URL(page.url()).pathname).toBe("/expenses");
    const readsBefore = server.periods.length;

    await page.goBack();
    await expect.poll(() => new URL(page.url()).pathname).toBe("/dashboard");
    // the figures are read again: what is on screen is not left from before Despesas
    await expect.poll(() => server.periods.length).toBeGreaterThan(readsBefore);
    await expectChosenPeriod();
  });
}

/// <reference lib="dom" />

import { expect, test } from "@playwright/test";
import {
  addDays,
  copyKeys,
  DAY,
  FakeServer,
  NOON,
  openHome,
  region,
  reopenWithoutNetwork,
  SOLD,
  waitCopySynced,
} from "./shared";

/** From `NOON` (23/10) to the last day of December, at the same hour. */
const DAYS_TO_YEAR_END = 69;
const YEAR_END = NOON + DAYS_TO_YEAR_END * DAY;
const YEAR_END_DAY = addDays(
  new Date(NOON).toISOString().slice(0, 10),
  DAYS_TO_YEAR_END
);

const LAST_MONTH_ADDRESS = /\/dashboard\?periodo=mes-passado$/;

test("sem conexão e com o mês virado, o cartão abre o Resultado no mês que mostra, com os números guardados", async ({
  page,
}) => {
  const server = new FakeServer({
    ...SOLD,
    days: { [YEAR_END_DAY]: [184_000, 6] },
    soldWithoutCost: 0,
  });
  await openHome(page, server, YEAR_END);
  await expect(region(page, "Vendas em dezembro")).toContainText("R$ 1.840,00");
  await expect.poll(() => copyKeys(page)).toHaveLength(3);
  await waitCopySynced(page);

  // the next day is January: nothing of the Worker answers, the files of the app still load
  await reopenWithoutNetwork(page, server, YEAR_END + DAY);
  await expect(region(page, "Vendas em dezembro")).toContainText("R$ 1.840,00");
  const card = region(page, "Resultado estimado");
  await expect(card).toContainText("R$ 552,00");

  await card.getByRole("link", { name: "Resultado estimado" }).click();

  await expect(page).toHaveURL(LAST_MONTH_ADDRESS);
  await expect(
    page.getByRole("heading", { level: 1, name: "Resultado" })
  ).toBeVisible();
  const figures = page.getByRole("main");
  await expect(figures).toContainText("R$ 552,00");
  await expect(figures).toContainText("R$ 1.840,00");
});

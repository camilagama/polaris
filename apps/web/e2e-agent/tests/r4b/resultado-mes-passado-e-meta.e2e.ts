import { test } from "@e2e-dev/web";
import { expect } from "e2e";

const PERIOD_BUTTON = /^Período: .+, editar$/;
const EMPTY_PERIOD = /^Sem vendas nem despesas em /;
const CREATED = "Meta criada.";

test("o Resultado de Mês passado, sem vendas, diz que não há vendas nem despesas", {
  session: "bb-r4b-achados-4",
  tags: ["r4b"],
}, async ({ app, screen }) => {
  await app.open("/dashboard");
  await screen.getByRole("button", { name: PERIOD_BUTTON }).tap();
  await screen
    .getByRole("group", { name: "Atalhos do período" })
    .getByRole("button", { exact: true, name: "Mês passado" })
    .tap();
  await expect(screen.getByText(EMPTY_PERIOD).first()).toBeVisible();
});

test("a meta criada em Metas continua na lista depois de recarregar a aba", {
  session: "bb-r4b-achados-2",
  tags: ["r4b"],
}, async ({ app, screen }) => {
  await app.open("/dashboard?aba=metas");
  await screen.getByRole("button", { name: "Nova meta" }).first().tap();
  const form = screen.getByRole("dialog", { name: "Nova meta" });
  await form.getByLabel("Alvo").fill("5.000,00");
  await form.getByRole("button", { name: "Criar meta" }).tap();
  await expect(screen.getByText(CREATED)).toBeVisible({ timeout: 20_000 });
  await app.open("/dashboard?aba=metas");
  await expect(
    screen.getByRole("region", { exact: true, name: "Metas" })
  ).toContainText("5.000,00");
});

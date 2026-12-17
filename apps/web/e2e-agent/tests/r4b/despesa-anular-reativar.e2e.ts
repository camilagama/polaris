import { test } from "@e2e-dev/web";
import { expect } from "e2e";

const AMOUNT_800 = /R\$\s800,00/;
const AMOUNT_850 = /R\$\s850,00/;

test("a despesa editada para 850 e anulada sai de Ativas, aparece em Anuladas e volta ao reativar", {
  session: "bb-r4b-achados-8",
  tags: ["r4b"],
}, async ({ app, screen }) => {
  await app.open("/expenses");
  await screen
    .getByRole("button", { exact: true, name: "Nova despesa" })
    .first()
    .tap();
  const form = screen.getByRole("dialog", { name: "Nova despesa" });
  await form.getByLabel("Valor", { exact: true }).fill("800,00");
  await form.getByRole("combobox", { exact: true, name: "Categoria" }).tap();
  await screen.getByRole("option").first().tap();
  await form.getByLabel("Descrição").fill("Aluguel QA");
  await form.getByRole("button", { name: "Registrar despesa" }).tap();
  await expect(screen.getByText("Despesa registrada.")).toBeVisible();
  await expect(screen.getByText(AMOUNT_800).first()).toBeVisible();

  await screen.getByRole("button", { name: "Editar despesa Aluguel QA" }).tap();
  const edit = screen.getByRole("dialog", { name: "Editar despesa" });
  await edit.getByLabel("Valor", { exact: true }).fill("850,00");
  await edit.getByRole("button", { name: "Salvar alterações" }).tap();
  await expect(screen.getByText("Despesa atualizada.")).toBeVisible();
  await expect(screen.getByText(AMOUNT_850).first()).toBeVisible();

  await screen
    .getByRole("button", { name: "Mais ações para Aluguel QA" })
    .tap();
  await screen
    .getByRole("menuitem", { name: "Anular despesa Aluguel QA" })
    .tap();
  await expect(
    screen.getByRole("button", { name: "Editar despesa Aluguel QA" })
  ).toBeHidden();
  const tabs = screen.getByRole("tablist", { exact: true, name: "Situação" });
  await tabs.getByRole("tab", { exact: true, name: "Anuladas" }).tap();
  await expect(screen.getByText(AMOUNT_850).first()).toBeVisible();
  await screen
    .getByRole("button", { name: "Reativar despesa Aluguel QA" })
    .tap();
  await tabs.getByRole("tab", { exact: true, name: "Ativas" }).tap();
  await expect(
    screen.getByRole("button", { name: "Editar despesa Aluguel QA" })
  ).toBeVisible({ timeout: 20_000 });
});

import { test } from "@e2e-dev/web";
import { expect } from "e2e";

const FOUR = /\b4\b/;
const THREE = /\b3\b/;
const WILL_ENTER = "2 vão entrar";
const ALREADY_THERE = "1 já existe (fica como está)";
const IMPORT_BUTTON = /^Importar 2 produtos/;
const IMPORTED = /Importamos 2 produtos/;

test("a planilha de 3 linhas, uma com o nome de um produto da loja, importa as outras 2 e elas chegam ao Estoque com a quantidade", {
  session: "bb-r4b-achados-7",
  tags: ["r4b"],
}, async ({ app, screen }) => {
  await app.open("/products");
  await screen.getByRole("button", { name: "Importar planilha" }).tap();
  const dialog = screen.getByRole("dialog", { name: "Importar planilha" });
  await dialog
    .getByLabel("Escolher arquivo", { exact: true })
    .setInputFiles("fixtures/produtos-r4b.csv");
  await dialog.getByRole("button", { name: "Ver a prévia" }).tap();
  await expect(dialog.getByText(WILL_ENTER)).toBeVisible();
  await expect(dialog.getByText(ALREADY_THERE)).toBeVisible();
  await dialog.getByRole("button", { name: IMPORT_BUTTON }).tap();
  await expect(
    dialog.getByRole("status").filter({ hasText: IMPORTED })
  ).toBeVisible({ timeout: 40_000 });

  await app.open("/inventory");
  const list = screen.getByRole("list", { name: "Saldos em estoque" });
  await expect(
    list.getByRole("listitem").filter({ hasText: "Boné de lã" }).first()
  ).toContainText(FOUR);
  await expect(
    list.getByRole("listitem").filter({ hasText: "Laço de cetim" }).first()
  ).toContainText(THREE);
});

import { test } from "@e2e-dev/web";
import { expect } from "e2e";

const SHIRT = /Camiseta/;
const STOCK_AFTER_SALE = /\b17\b/;

test("a venda dividida em 2 partes baixa o estoque da camiseta em 1 unidade", {
  session: "bb-r4b-achados-1",
  tags: ["r4b"],
}, async ({ app, screen }) => {
  await app.open("/sales");
  await screen
    .getByRole("combobox", { name: "Produto ou variante" })
    .fill("Camiseta");
  await screen.getByRole("option", { name: SHIRT }).first().tap();
  await screen
    .getByRole("button", { exact: true, name: "Dividir pagamento" })
    .tap();
  const first = screen.getByRole("group", { exact: true, name: "Parte 1" });
  const second = screen.getByRole("group", { exact: true, name: "Parte 2" });
  await first.getByRole("combobox", { exact: true, name: "Método" }).tap();
  await screen.getByRole("option", { exact: true, name: "Pix" }).tap();
  await first.getByLabel("Valor").fill("20,00");
  await second.getByRole("combobox", { exact: true, name: "Método" }).tap();
  await screen.getByRole("option", { exact: true, name: "Dinheiro" }).tap();
  const withoutProfile = async (part: typeof first) => {
    await part
      .getByRole("combobox", { exact: true, name: "Perfil de pagamento" })
      .tap();
    await screen
      .getByRole("option", { exact: true, name: "Sem perfil de pagamento" })
      .tap();
  };
  await withoutProfile(first);
  await withoutProfile(second);
  await screen.getByRole("button", { name: "Confirmar venda" }).tap();
  await expect(
    screen.getByRole("link", { name: "Ver detalhes e histórico da venda" })
  ).toBeVisible();

  await app.open("/inventory?busca=Camiseta");
  const list = screen.getByRole("list", { name: "Saldos em estoque" });
  await expect(
    list.getByRole("listitem").filter({ hasText: "Camiseta básica" }).first()
  ).toContainText(STOCK_AFTER_SALE);
});

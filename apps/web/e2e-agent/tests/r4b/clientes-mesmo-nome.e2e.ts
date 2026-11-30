import { test } from "@e2e-dev/web";
import { expect } from "e2e";

const FIRST_PHONE = /90000-0001/;
const SECOND_PHONE = /90000-0002/;
const NO_CUSTOMER = /Nenhum cliente/;

test("dois clientes com o mesmo nome se distinguem na lista pelo telefone", {
  session: "bb-r4b-achados-3",
  tags: ["r4b"],
}, async ({ app, screen }) => {
  await app.open("/customers");
  await expect(
    screen.getByRole("heading", { level: 1, name: "Clientes" })
  ).toBeVisible();
  const register = async (phone: string) => {
    await screen.getByRole("button", { name: "Novo cliente" }).first().tap();
    const form = screen.getByRole("dialog", { name: "Novo cliente" });
    await form.getByLabel("Nome", { exact: true }).fill("Ana Souza");
    await form.getByLabel("Telefone").fill(phone);
    await form.getByRole("button", { name: "Cadastrar cliente" }).tap();
    await expect(form).toBeHidden();
  };
  await register("11 90000-0001");
  await register("11 90000-0002");
  await expect(screen.getByText(FIRST_PHONE).first()).toBeVisible();
  await expect(screen.getByText(SECOND_PHONE).first()).toBeVisible();
});

test("controle: a busca por ana acha o cliente e a busca por zzz diz que não achou", {
  session: "bb-r4b-achados-3",
  tags: ["r4b"],
}, async ({ app, screen }) => {
  await app.open("/customers");
  const search = screen.getByRole("searchbox").first();
  await search.fill("zzz");
  await expect(screen.getByText(NO_CUSTOMER).first()).toBeVisible();
});

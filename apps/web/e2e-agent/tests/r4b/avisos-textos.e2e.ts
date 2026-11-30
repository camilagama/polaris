import { test } from "@e2e-dev/web";
import { expect } from "e2e";

const SHIRT = /Camiseta/;
const SERVER_NOTE = /servidor/i;
const ONLINE_NOTE = "Vale depois que o servidor confirmar.";
const NO_CLOSED_STORE = "Não encontramos uma loja encerrada nesta conta.";
const OFFLINE_OFF = "O modo offline não está ativo neste aparelho.";
const REFUSED_SUBTITLE = "O que o servidor recusou e precisa da sua decisão.";

test("a nota sob Confirmar venda não usa a palavra servidor", {
  session: "bb-r4b-achados-5",
  tags: ["r4b"],
}, async ({ app, screen }) => {
  await app.open("/sales");
  await screen
    .getByRole("combobox", { name: "Produto ou variante" })
    .fill("Camiseta");
  await screen.getByRole("option", { name: SHIRT }).first().tap();
  await expect(
    screen.getByRole("button", { name: "Confirmar venda" }).first()
  ).toBeVisible();
  await expect(screen.getByText(SERVER_NOTE).first()).toBeHidden();
});

test("controle: a nota existe com o texto do DESIGN.md", {
  session: "bb-r4b-achados-5",
  tags: ["r4b"],
}, async ({ app, screen }) => {
  await app.open("/sales");
  await screen
    .getByRole("combobox", { name: "Produto ou variante" })
    .fill("Camiseta");
  await screen.getByRole("option", { name: SHIRT }).first().tap();
  await expect(screen.getByText(ONLINE_NOTE).first()).toBeVisible();
});

test("a loja ativa em /loja-encerrada não vê o título Loja encerrada", {
  session: "bb-r4b-achados-5",
  tags: ["r4b"],
}, async ({ app, screen }) => {
  await app.open("/loja-encerrada");
  await expect(screen.getByText(NO_CLOSED_STORE)).toBeVisible();
  await expect(
    screen.getByRole("heading", { exact: true, name: "Loja encerrada" })
  ).toBeHidden();
});

test("em /attention sem runtime offline a tela não mostra o subtítulo dos registros recusados", {
  session: "bb-r4b-achados-5",
  tags: ["r4b"],
}, async ({ app, screen }) => {
  await app.open("/attention");
  await expect(screen.getByText(OFFLINE_OFF)).toBeVisible();
  await expect(
    screen.getByRole("heading", { exact: true, name: "Pendências" })
  ).toBeVisible();
  await expect(screen.getByText(REFUSED_SUBTITLE)).toBeHidden();
});

test("controle: um endereço que não existe tem saída para o Início", {
  session: "bb-r4b-achados-5",
  tags: ["r4b"],
}, async ({ app, screen }) => {
  await app.open("/xyz");
  await expect(
    screen.getByRole("link", { name: "Ir para o Início" })
  ).toBeVisible();
});

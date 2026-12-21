/// <reference lib="dom" />
import type { Page, Route } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { onPhone } from "./settings-nav";
import { serveHealth, WORKER_MARK } from "./worker-mark";

/**
 * Estoque in Configurações in the real route, with the API answered by the test: the tab opens from its address, in
 * the strip and in the list of the phone, between Catálogo público and Assinatura; the field opens with the saved
 * limit; a bad value is said in the field with no call; saving says the result with the focus, a refusal keeps what was
 * typed, and the copy of the limit stays on the device.
 */
const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const PATH = "/configuracoes?aba=estoque";
const COPY_KEY = `polaris.offline.stockSettings.${ORGANIZATION.id}`;
const FIELD = "Avisar quando restarem até";
const ERROR_TEXT =
  "Informe um número inteiro de 1 a 9999, ou deixe vazio para não avisar.";
const AVISO = /^Aviso /;
const NOW = new Date("2026-10-30T15:00:00.000Z");

const rpc = (json: unknown, status = 200) => ({
  body: JSON.stringify({ json, meta: [] }),
  contentType: "application/json",
  headers: { ...WORKER_MARK },
  status,
});

interface Calls {
  saves: Record<string, unknown>[];
}

type SaveAnswer = (route: Route, input: Record<string, unknown>) => unknown;

async function openTab(
  page: Page,
  {
    saved = 3,
    save = (_route, input) => rpc({ changed: true, ...input }),
  }: { save?: SaveAnswer; saved?: number | null } = {}
): Promise<Calls> {
  const calls: Calls = { saves: [] };
  await page.route("**/api/auth/get-session", (route) =>
    route.fulfill({
      body: JSON.stringify({ session: { id: "s" }, user: { id: "u" } }),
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
    if (procedure === "organization/listMine") {
      return route.fulfill(
        rpc({ billingSelfService: true, organizations: [ORGANIZATION] })
      );
    }
    if (procedure === "stockSettings/get") {
      return route.fulfill(rpc({ lowStockThreshold: saved }));
    }
    if (procedure === "stockSettings/save") {
      const { json } = route.request().postDataJSON() as {
        json: Record<string, unknown>;
      };
      calls.saves.push(json);
      const answer = save(route, json);
      return route.fulfill(answer as ReturnType<typeof rpc>);
    }
    return route.abort("internetdisconnected");
  });
  await page.goto(PATH);
  return calls;
}

const field = (page: Page) => page.getByLabel(FIELD);
/** The result of the save: the other `status` regions of the page are the sync chip and the shell's live region. */
const notice = (page: Page) =>
  page.getByRole("status").filter({ hasText: AVISO });
const saveButton = (page: Page) =>
  page.getByRole("button", { name: "Salvar alterações" });

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(NOW);
});

test("a aba abre pelo endereço, depois de Catálogo público e antes de Assinatura, com o valor salvo", async ({
  page,
}) => {
  await openTab(page);
  await expect(field(page)).toHaveValue("3");
  await expect(page.getByText("Deixe vazio para não avisar.")).toBeVisible();
  await expect(page.getByText("unidades", { exact: true })).toBeVisible();
  if (onPhone(page)) {
    await expect(
      page.getByRole("link", { name: "Voltar para Configurações" })
    ).toBeVisible();
    return;
  }
  const tabs = page.getByRole("tablist", { name: "Configurações da loja" });
  await expect(tabs.getByRole("tab")).toHaveText([
    "Formas de receber",
    "Catálogo público",
    "Estoque",
    "Assinatura",
    "Seus dados",
  ]);
  await expect(
    tabs.getByRole("tab", { exact: true, name: "Estoque" })
  ).toHaveAttribute("aria-selected", "true");
});

test("na lista do celular a linha Estoque vem entre Catálogo público e Assinatura", async ({
  page,
}) => {
  test.skip(!onPhone(page), "a lista só existe abaixo de 760 px");
  await openTab(page);
  await page.goto("/configuracoes");
  await expect(
    page.getByRole("list", { name: "Configurações da loja" }).getByRole("link")
  ).toHaveText([
    "Formas de receber",
    "Catálogo público",
    "Estoque",
    "Assinatura",
    "Seus dados",
  ]);
});

test("valor inválido é dito no campo, com o foco, sem chamar o servidor; mexer no campo tira o aviso", async ({
  page,
}) => {
  const calls = await openTab(page);
  for (const typed of ["0", "10000", "-1", "2,5", "abc"]) {
    // biome-ignore lint/performance/noAwaitInLoops: one value after the other, on the same field
    await field(page).fill(typed);
    await saveButton(page).click();
    await expect(page.getByText(ERROR_TEXT)).toBeVisible();
    await expect(field(page)).toBeFocused();
    await expect(field(page)).toHaveValue(typed);
  }
  await field(page).fill("4");
  await expect(page.getByText(ERROR_TEXT)).toHaveCount(0);
  expect(calls.saves).toEqual([]);
});

test("salvar diz o resultado no alto, com o foco, e guarda a cópia no aparelho", async ({
  page,
}) => {
  const calls = await openTab(page, { saved: null });
  await expect(field(page)).toHaveValue("");
  await field(page).fill("1");
  await expect(page.getByText("unidade", { exact: true })).toBeVisible();
  await saveButton(page).click();

  const status = notice(page);
  await expect(status).toContainText(
    "Aviso ligado: variantes com até 1 unidade aparecem como Baixo."
  );
  await expect(page.getByRole("group").filter({ has: status })).toBeFocused();
  expect(calls.saves).toEqual([
    { lowStockThreshold: 1, organizationId: ORGANIZATION.id },
  ]);
  expect(
    await page.evaluate((key) => localStorage.getItem(key), COPY_KEY)
  ).toBe('{"lowStockThreshold":1}');

  await field(page).fill("");
  await saveButton(page).click();
  await expect(notice(page)).toContainText("Aviso desligado.");
});

test("a recusa do servidor aparece como alerta e o digitado fica", async ({
  page,
}) => {
  await openTab(page, {
    save: () =>
      rpc(
        {
          code: "FORBIDDEN",
          defined: false,
          message: "FORBIDDEN",
          status: 403,
        },
        403
      ),
  });
  await field(page).fill("8");
  await saveButton(page).click();

  await expect(page.getByRole("alert")).toContainText(
    "Sua conta não tem acesso a esta loja ou a esta ação."
  );
  await expect(field(page)).toHaveValue("8");
});

test("sem conexão não grava: o botão aponta para o aviso de conexão", async ({
  page,
}) => {
  const calls = await openTab(page);
  await expect(field(page)).toHaveValue("3");
  await page.context().setOffline(true);
  await field(page).fill("5");
  await expect(saveButton(page)).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByText("Esta tela precisa de conexão.")).toBeVisible();
  await saveButton(page).click({ force: true });
  expect(calls.saves).toEqual([]);
});

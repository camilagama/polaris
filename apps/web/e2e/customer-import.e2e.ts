/// <reference lib="dom" />
import type { Locator, Page, Route } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { serveHealth, WORKER_MARK } from "./worker-mark";

/**
 * The dialog "Importar planilha" of Clientes in the real route, with the API answered by the test, which keeps the
 * customers of the store as a server would (the server mode, no offline runtime):
 * - AC-CD1-2: a file of 6 rows (3 valid, 1 the store has, 1 repeated in the file, 1 without contact): the preview
 *   counts them and nothing is written before "Criar";
 * - AC-CD1-4: the rows that entered are the ones the list shows, and the result says the rest;
 * - AC-CD1-6: a name that is a formula or HTML is drawn as text in the list and runs nothing;
 * - AC-CD1-3: the same file again says "0 vão ser criados" and writes nothing; a connection that drops with an
 *   answer lost creates the customer once;
 * - AC-CD1-9: without a connection the button is off with its reason, and a run that loses the connection says what
 *   entered and goes on from where it stopped.
 * Each call is one row and goes at most every 7 s (`IMPORT_CALL_INTERVAL_MS`): the tests keep few rows.
 */
const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const NOW = new Date("2026-10-27T12:00:00.000Z");
const IMPORT_DIALOG = "Importar planilha";
const OFFLINE_REASON = "Importar planilha precisa de conexão.";
const FILE_NOT_KEPT = /O arquivo não é guardado/;
const OFFLINE_REASON_RUN = /Quando ela voltar, continue de onde parou\./;

const rpc = (json: unknown, status = 200) => ({
  body: JSON.stringify({ json, meta: [] }),
  contentType: "application/json",
  headers: { ...WORKER_MARK },
  status,
});

interface StoreCustomer {
  archivedAt: string | null;
  email: string | null;
  id: string;
  name: string;
  notes: string | null;
  phone: string | null;
}

const customerOf = (
  fields: Partial<StoreCustomer> & { id: string; name: string }
) => ({
  anonymizedAt: null,
  archivedAt: null,
  createdAt: NOW.toISOString(),
  email: null,
  notes: null,
  organizationId: ORGANIZATION.id,
  phone: null,
  status: fields.archivedAt ? "archived" : "active",
  updatedAt: NOW.toISOString(),
  version: 1,
  ...fields,
});

interface ServerOptions {
  /** What the server does with each call of `customer.create` before it answers (by its number, from 1). */
  beforeAnswer?: (call: number) => Promise<"answer" | "lost">;
}

async function openCustomers(page: Page, { beforeAnswer }: ServerOptions = {}) {
  await page.clock.setFixedTime(NOW);
  const store = {
    created: [] as { name: string; phone: string | null }[],
    customers: [
      customerOf({
        id: "0199c2d0-0000-7000-8000-00000000c001",
        name: "Duda Existente",
        phone: "11900000001",
      }),
    ] as ReturnType<typeof customerOf>[],
    duplicateChecks: 0,
    listReads: 0,
  };
  await page.route("**/api/auth/get-session", (route) =>
    route.fulfill({
      body: JSON.stringify({ session: { id: "s" }, user: { id: "u" } }),
      contentType: "application/json",
      headers: { ...WORKER_MARK },
    })
  );
  await serveHealth(page);
  await page.route("**/rpc/**", async (route: Route) => {
    const procedure = new URL(route.request().url()).pathname.replace(
      "/rpc/",
      ""
    );
    const body = () =>
      (route.request().postDataJSON() as { json: Record<string, unknown> })
        .json;
    switch (procedure) {
      case "organization/listMine":
        return route.fulfill(rpc({ organizations: [ORGANIZATION] }));
      case "customer/list": {
        store.listReads += 1;
        const status = body().status as string;
        return route.fulfill(
          rpc({
            customers: store.customers.filter((customer) =>
              status === "archived"
                ? customer.status === "archived"
                : customer.status === "active"
            ),
          })
        );
      }
      case "customer/findPossibleDuplicates": {
        store.duplicateChecks += 1;
        const { email, phone } = body() as {
          email?: string | null;
          phone?: string | null;
        };
        const matches = store.customers
          .filter(
            (customer) =>
              (phone && customer.phone === phone) ||
              (email && customer.email?.toLowerCase() === email.toLowerCase())
          )
          .map((customer) => ({ customer, matchedBy: ["phone"] }));
        return route.fulfill(rpc({ matches }));
      }
      case "customer/create": {
        const input = body() as {
          email: string | null;
          name: string;
          notes: string | null;
          phone: string | null;
        };
        store.created.push({ name: input.name, phone: input.phone });
        store.customers.push(
          customerOf({
            email: input.email,
            id: `0199c2d0-0000-7000-8000-00000000d${String(store.created.length).padStart(3, "0")}`,
            name: input.name,
            notes: input.notes,
            phone: input.phone,
          })
        );
        const fate = (await beforeAnswer?.(store.created.length)) ?? "answer";
        return fate === "lost"
          ? route.abort("internetdisconnected")
          : route.fulfill(rpc(store.customers.at(-1)));
      }
      default:
        return route.abort("internetdisconnected");
    }
  });
  await page.goto("/customers");
  await expect(
    page.getByRole("heading", { exact: true, level: 1, name: "Clientes" })
  ).toBeVisible();
  return store;
}

const dialogOf = (page: Page) =>
  page.getByRole("dialog", { name: IMPORT_DIALOG });

async function chooseFile(page: Page, lines: readonly string[]) {
  await dialogOf(page)
    .locator('input[type="file"]')
    .setInputFiles({
      buffer: Buffer.from(`${lines.join("\r\n")}\r\n`, "utf8"),
      mimeType: "text/csv",
      name: "clientes.csv",
    });
  await expect(dialogOf(page).getByText("clientes.csv")).toBeVisible();
}

const statusIn = (dialog: Locator, text: string | RegExp) =>
  dialog.getByRole("status").filter({ hasText: text });

const SIX_ROWS = [
  "Nome;Telefone;E-mail;Observações",
  "Ana Lima;(11) 98888-7777;ana@exemplo.com;Indicação da Bia",
  '"=HYPERLINK(""http://exemplo.test"",""clique"")";11977776666;;',
  "<img src=x onerror=window.__pwned=1>;;img@exemplo.com;",
  "Duda Existente;11900000001;;",
  "Eli Repetida;(11) 98888-7777;;",
  "Sem Contato;;;",
];

test("AC-CD1-2, AC-CD1-4, AC-CD1-6 e AC-CD1-3: a prévia não grava; a confirmação cria só as válidas como texto; o mesmo arquivo de novo não cria ninguém", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const store = await openCustomers(page);

  await page.getByRole("button", { name: "Importar planilha" }).click();
  const dialog = dialogOf(page);
  await expect(dialog.getByText("Passo 1 de 4 · Arquivo")).toBeVisible();
  await expect(
    dialog.getByText(
      "Cria clientes novos a partir de um arquivo CSV. Não altera nem apaga os clientes que já existem."
    )
  ).toBeVisible();
  await expect(dialog.getByText(FILE_NOT_KEPT)).toBeVisible();
  await chooseFile(page, SIX_ROWS);
  await dialog.getByRole("button", { name: "Ver a prévia" }).click();

  await expect(dialog.getByText("Passo 2 de 4 · Prévia")).toBeVisible();
  await Promise.all(
    [
      "6 linhas no arquivo",
      "3 vão ser criados",
      "1 já existe (fica como está)",
      "2 com erro (não entram)",
    ].map((line) =>
      expect(dialog.getByText(line, { exact: true })).toBeVisible()
    )
  );
  const errors = dialog.getByRole("table", {
    name: "Linhas do arquivo: Com erro",
  });
  await expect(errors.getByRole("columnheader")).toHaveText([
    "Linha",
    "Nome",
    "Situação",
  ]);
  await expect(errors).toContainText(
    "Linha repetida: o telefone ou o e-mail é o mesmo da linha 2."
  );
  await expect(errors).toContainText(
    "Informe ao menos um telefone ou e-mail para o cliente."
  );
  // after the preview, and after going back: nothing written
  expect(store.created).toEqual([]);
  await dialog.getByRole("button", { name: "Voltar" }).click();
  await expect(dialog.getByText("Passo 1 de 4 · Arquivo")).toBeVisible();
  expect(store.created).toEqual([]);
  await dialog.getByRole("button", { name: "Ver a prévia" }).click();

  await dialog.getByRole("button", { name: "Criar 3 clientes" }).click();
  await expect(statusIn(dialog, "3 clientes criados.")).toBeVisible({
    timeout: 45_000,
  });
  await expect(statusIn(dialog, "2 linhas não entraram.")).toBeVisible();
  await expect(
    statusIn(dialog, "1 já estava na loja e ficou como estava.")
  ).toBeVisible();
  expect(store.created.map((customer) => customer.name)).toEqual([
    "Ana Lima",
    '=HYPERLINK("http://exemplo.test","clique")',
    "<img src=x onerror=window.__pwned=1>",
  ]);

  await dialog.getByRole("button", { name: "Ver os clientes" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "3 clientes criados pela planilha." })
  ).toBeVisible();
  // the list shows the four customers of the store: the three of the file and the one that was already there
  const list = page.locator("[data-customer-id]");
  await expect(list).toHaveCount(4);
  await expect(page.getByText("Ana Lima")).toBeVisible();
  await expect(
    page.getByText('=HYPERLINK("http://exemplo.test","clique")')
  ).toBeVisible();
  await expect(
    page.getByText("<img src=x onerror=window.__pwned=1>")
  ).toBeVisible();
  await expect(page.locator("main img")).toHaveCount(0);
  expect(
    await page.evaluate(() => (window as { __pwned?: number }).__pwned)
  ).toBeUndefined();

  // the same file again: nobody to create, and nothing sent
  await page.getByRole("button", { name: "Importar planilha" }).click();
  await chooseFile(page, SIX_ROWS);
  await dialog.getByRole("button", { name: "Ver a prévia" }).click();
  await expect(
    dialog.getByText("0 vão ser criados", { exact: true })
  ).toBeVisible();
  await expect(
    dialog.getByText("4 já existem (ficam como estão)", { exact: true })
  ).toBeVisible();
  const create = dialog.getByRole("button", { name: "Criar 0 clientes" });
  await expect(create).toHaveAttribute("aria-disabled", "true");
  await create.click({ force: true });
  expect(store.created).toHaveLength(3);
});

test("AC-CD1-9 e AC-CD1-3: sem conexão o botão fica desligado com o motivo; a conexão que cai no meio, com uma resposta perdida, diz o que entrou e continua sem duplicar", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const store = await openCustomers(page, {
    beforeAnswer: async (call) => {
      if (call === 2) {
        // the server created the second customer, and the connection went before its answer
        await page.context().setOffline(true);
        return "lost";
      }
      return "answer";
    },
  });

  await page.context().setOffline(true);
  const button = page.getByRole("button", { name: "Importar planilha" });
  await expect(button).toHaveAttribute("aria-disabled", "true");
  await expect(button).toHaveAccessibleDescription(OFFLINE_REASON);
  await page.context().setOffline(false);
  await expect(button).not.toHaveAttribute("aria-disabled", "true");

  await button.click();
  const dialog = dialogOf(page);
  await chooseFile(page, [
    "Nome;Telefone",
    "Alfa;11911110001",
    "Beta;11911110002",
    "Gama;11911110003",
  ]);
  await dialog.getByRole("button", { name: "Ver a prévia" }).click();
  await dialog.getByRole("button", { name: "Criar 3 clientes" }).click();
  await expect(dialog.getByText("Passo 3 de 4 · Importando")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Fechar" })).toHaveCount(0);

  await expect(
    statusIn(dialog, "Sem conexão. 1 cliente entrou; 2 faltam.")
  ).toBeVisible({ timeout: 30_000 });
  const again = dialog.getByRole("button", { name: "Continuar de onde parou" });
  await expect(again).toHaveAttribute("aria-disabled", "true");
  await expect(again).toHaveAccessibleDescription(OFFLINE_REASON_RUN);
  expect(store.customers.map((customer) => customer.name)).toEqual([
    "Duda Existente",
    "Alfa",
    "Beta",
  ]);

  await page.context().setOffline(false);
  await expect(again).not.toHaveAttribute("aria-disabled", "true");
  await again.click();
  await expect(statusIn(dialog, "3 clientes criados.")).toBeVisible({
    timeout: 45_000,
  });
  // the one whose answer was lost was asked about before it was sent again: the store has it once
  expect(store.customers.map((customer) => customer.name)).toEqual([
    "Duda Existente",
    "Alfa",
    "Beta",
    "Gama",
  ]);
  expect(store.created.map((customer) => customer.name)).toEqual([
    "Alfa",
    "Beta",
    "Gama",
  ]);
  expect(store.duplicateChecks).toBeGreaterThanOrEqual(1);
});

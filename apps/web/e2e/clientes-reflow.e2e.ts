/// <reference lib="dom" />
import type { Page } from "@playwright/test";
import { expect } from "@playwright/test";
import {
  expectBadgesAtRight,
  expectBadgesBelow,
  rowGeometries,
} from "./lista-selo";
import {
  assertNoEllipsis,
  assertNoPageScroll,
  assertNothingClipped,
  expectReflowFont,
  openReflowViewport,
  reflowTest,
  skipOutsideChromium,
} from "./reflow";
import { serveHealth, WORKER_MARK } from "./worker-mark";

/**
 * The customer list read at 320 px with the browser font at 20 px (`./reflow`): the phone and the e-mail of every row
 * are whole, each on a line of its own when they do not fit side by side, and the row is still the one button that
 * opens the form. With the default font (16 px) a short phone and e-mail stay on one line.
 */
skipOutsideChromium();

const TOUCH = 44;
const EDIT_NAME = /Editar/;
const NAME_LENGTH = 60;
const EMAIL_LENGTH = 40;
const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const NOW = new Date("2026-10-14T12:00:00-03:00");
const DAY = NOW.toISOString();
const daysAgo = (days: number) =>
  new Date(NOW.getTime() - days * 86_400_000).toISOString().slice(0, 10);
const id = (n: number) => `0199c2d0-0000-7000-8000-0000000000${n}`;

const LONG_NAME =
  "Maria Fernanda de Albuquerque e Souza Cavalcanti de Oliveira Santos";
const LONG_EMAIL = "mariafernanda.albuquerque@exemplo.com.br";

const customer = (n: number, name: string, extra: object = {}) => ({
  anonymizedAt: null,
  archivedAt: null,
  createdAt: DAY,
  email: null,
  id: id(60 + n),
  name,
  notes: null,
  organizationId: ORGANIZATION.id,
  phone: "11912345678",
  status: "active",
  updatedAt: DAY,
  version: 1,
  ...extra,
});

const ONLY_EMAIL = "caio.prado.de.almeida.junior@exemplo.com";
const WIDE = customer(1, LONG_NAME, {
  email: LONG_EMAIL,
  lastPurchaseOn: daysAgo(300),
});
const ONLY_PHONE = customer(2, "Bia Souza", { lastPurchaseOn: daysAgo(2) });
const NO_PHONE = customer(3, "Caio Prado", {
  email: ONLY_EMAIL,
  lastPurchaseOn: null,
  phone: null,
});
const SHORT = customer(4, "Ana", { email: "a@b.co", phone: "1133334444" });
const ACTIVE = [WIDE, ONLY_PHONE, NO_PHONE, SHORT];
const ARCHIVED_WIDE = customer(5, "Dora Archived Customer", {
  archivedAt: DAY,
  email: LONG_EMAIL,
  status: "archived",
});
const ANONYMIZED = customer(6, "Cliente anonimizado", {
  anonymizedAt: DAY,
  archivedAt: DAY,
  email: null,
  phone: null,
  status: "archived",
});
const ARCHIVED = [ARCHIVED_WIDE, ANONYMIZED];

const rpc = (json: unknown) => ({
  body: JSON.stringify({ json, meta: [] }),
  contentType: "application/json",
  headers: { ...WORKER_MARK },
});

async function openCustomers(page: Page, width: number, fontPixels: number) {
  const asked: string[] = [];
  await openReflowViewport(page, { fontPixels, width });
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
    asked.push(procedure);
    if (procedure === "organization/listMine") {
      return route.fulfill(rpc({ organizations: [ORGANIZATION] }));
    }
    if (procedure === "customer/list") {
      const status = route.request().postDataJSON()?.json?.status;
      return route.fulfill(
        rpc({ customers: status === "archived" ? ARCHIVED : ACTIVE })
      );
    }
    return route.abort("internetdisconnected");
  });
  await page.clock.setFixedTime(NOW);
  await page.goto("/customers");
  await expect(
    page.getByRole("heading", { exact: true, level: 1, name: "Clientes" })
  ).toBeVisible();
  await expect(page.locator("[data-customer-id]")).toHaveCount(ACTIVE.length);
  await expectReflowFont(page, fontPixels);
  return asked;
}

/** The lines the contacts of one row take: the top of each contact box, and whether it is whole. */
function contactBoxes(page: Page, customerId: string) {
  return page.evaluate((target) => {
    const support = document.getElementById(`customer-support-${target}`);
    if (support === null) {
      return null;
    }
    return {
      contacts: [...support.children].map((item) => {
        const { bottom, left, right, top } = item.getBoundingClientRect();
        return {
          bottom,
          clientWidth: item.clientWidth,
          left,
          right,
          scrollWidth: item.scrollWidth,
          text: item.textContent ?? "",
          top,
        };
      }),
      row: (() => {
        const { left, right } = support
          .closest("li")
          ?.getBoundingClientRect() ?? {
          left: 0,
          right: 0,
        };
        return { left, right };
      })(),
      text: support.textContent ?? "",
    };
  }, customerId);
}

reflowTest(
  "a 320 px com letra de 20 px o telefone e o e-mail leem inteiros, cada um na sua linha",
  async ({ page }) => {
    await openCustomers(page, 320, 20);
    const both = await contactBoxes(page, WIDE.id);
    expect(both?.contacts.map((item) => item.text)).toEqual([
      "(11) 91234-5678",
      LONG_EMAIL,
    ]);
    const [phone, email] = both?.contacts ?? [];
    expect(email?.text.length ?? 0).toBeGreaterThanOrEqual(EMAIL_LENGTH);
    await expect(
      page.getByRole("button", { exact: true, name: `Editar ${LONG_NAME}` })
    ).toBeVisible();
    expect(LONG_NAME.length).toBeGreaterThanOrEqual(NAME_LENGTH);
    expect(
      email?.top ?? 0,
      "o e-mail desce para a sua linha"
    ).toBeGreaterThanOrEqual(phone?.bottom ?? Number.POSITIVE_INFINITY);
    for (const item of both?.contacts ?? []) {
      expect(item.scrollWidth, item.text).toBeLessThanOrEqual(
        item.clientWidth + 1
      );
      expect(item.right, `${item.text} dentro da linha`).toBeLessThanOrEqual(
        (both?.row.right ?? 0) + 0.5
      );
      expect(item.left).toBeGreaterThanOrEqual((both?.row.left ?? 0) - 0.5);
    }
    const onlyPhone = await contactBoxes(page, ONLY_PHONE.id);
    expect(onlyPhone?.text).toBe("(11) 91234-5678");
    const onlyEmail = await contactBoxes(page, NO_PHONE.id);
    expect(onlyEmail?.text).toBe(ONLY_EMAIL);
    const list = page.getByRole("list", {
      exact: true,
      name: "Clientes cadastrados",
    });
    await assertNothingClipped(list);
    await assertNoEllipsis(list.locator("[data-customer-id]"));
    await assertNoPageScroll(page);
  }
);

reflowTest(
  "a 320 px com letra de 20 px o cliente arquivado e o anonimizado leem inteiros",
  async ({ page }) => {
    await openCustomers(page, 320, 20);
    await page.getByRole("tab", { name: "Arquivados" }).click();
    await expect(page.locator("[data-customer-id]")).toHaveCount(
      ARCHIVED.length
    );
    const archived = await contactBoxes(page, ARCHIVED_WIDE.id);
    expect(archived?.contacts.map((item) => item.text)).toEqual([
      "(11) 91234-5678",
      LONG_EMAIL,
    ]);
    const anonymized = page.locator(`[data-customer-id="${ANONYMIZED.id}"]`);
    await expect(anonymized).toContainText("Cliente anonimizado");
    await expect(anonymized).toContainText("Dados pessoais removidos");
    await expect(
      anonymized.getByRole("button", { name: EDIT_NAME })
    ).toHaveCount(0);
    const list = page.getByRole("list", {
      exact: true,
      name: "Clientes arquivados",
    });
    await assertNothingClipped(list);
    await assertNoEllipsis(list.locator("[data-customer-id]"));
    await assertNoPageScroll(page);
  }
);

reflowTest(
  "a linha continua um botão só que abre o formulário, com 44 px e o mesmo nome",
  async ({ page }) => {
    await openCustomers(page, 320, 20);
    const boxes = await Promise.all(
      ACTIVE.map(async (entry) => {
        const button = page.getByRole("button", {
          exact: true,
          name: `Editar ${entry.name}`,
        });
        await expect(button).toHaveCount(1);
        return { box: await button.boundingBox(), name: entry.name };
      })
    );
    for (const { box, name } of boxes) {
      expect(box?.height ?? 0, name).toBeGreaterThanOrEqual(TOUCH);
      expect(box?.width ?? 0, name).toBeGreaterThanOrEqual(TOUCH);
    }
    await page
      .getByRole("button", { exact: true, name: `Editar ${LONG_NAME}` })
      .click();
    await expect(
      page.getByRole("dialog", { name: "Editar cliente" })
    ).toBeVisible();
  }
);

reflowTest(
  "a 360 px o aviso de arquivar traz o nome entre aspas, sem cortar nem rolar de lado",
  async ({ page }) => {
    await openCustomers(page, 360, 16);
    const archived = {
      ...WIDE,
      archivedAt: DAY,
      status: "archived",
      version: 2,
    };
    await page.route("**/rpc/customer/archive", (route) =>
      route.fulfill(rpc({ customer: archived }))
    );
    await page
      .getByRole("button", { name: `Mais ações para ${LONG_NAME}` })
      .click();
    await page.getByRole("menuitem", { name: "Arquivar" }).click();
    const notice = page.getByRole("status").filter({
      hasText: `Cliente “${LONG_NAME}” arquivado.`,
    });
    await expect(notice).toBeVisible();
    await assertNothingClipped(notice);
    await assertNoPageScroll(page);
  }
);

const WIDE_WINDOW = 1280;
/** The device's own registration after the session opens: the shell's call, not something the list screen reads. */
const DEVICE_REGISTRATION = "device/register";
const OPENING_CALLS = new Set(["customer/list", "organization/listMine"]);

reflowTest(
  "a abertura de Clientes chama organization/listMine e customer/list, nenhuma outra rota de dados e sem customer/get, e a última compra aparece nas linhas que a têm",
  async ({ page }) => {
    const asked = await openCustomers(page, 360, 16);
    await page.waitForLoadState("networkidle");
    const reads = asked.filter((name) => name !== DEVICE_REGISTRATION);
    expect(
      new Set(reads),
      "cada chamada da abertura aparece e nenhuma rota fora da lista é chamada"
    ).toEqual(OPENING_CALLS);
    expect(
      asked.filter(
        (name) => name.startsWith("customer/") && name !== "customer/list"
      ),
      "sem chamada extra de dados do cliente"
    ).toEqual([]);
    await expect(page.locator("[data-last-purchase]")).toHaveText([
      "Última compra em 18/12/2025",
      "Última compra há 2 dias",
      "Sem compras",
    ]);
    await expect(
      page
        .locator(`[data-customer-id="${SHORT.id}"]`)
        .locator("[data-last-purchase]")
    ).toHaveCount(0);
  }
);

for (const width of [360, WIDE_WINDOW]) {
  const together = width === WIDE_WINDOW;
  reflowTest(
    `a ${width} px com letra de 16 px o telefone e o e-mail curtos ficam ${together ? "na mesma linha" : "cada um na sua linha"}`,
    async ({ page }) => {
      await openCustomers(page, width, 16);
      const short = await contactBoxes(page, SHORT.id);
      expect(short?.contacts.map((item) => item.text)).toEqual([
        "(11) 3333-4444",
        "a@b.co",
      ]);
      expect(short?.text).not.toContain("·");
      const [phone, email] = short?.contacts ?? [];
      if (together) {
        expect(
          Math.abs((email?.top ?? 0) - (phone?.top ?? 0)),
          "na mesma linha"
        ).toBeLessThanOrEqual(1);
      } else {
        expect(
          email?.top ?? 0,
          "o e-mail na sua própria linha, sem separador pendurado"
        ).toBeGreaterThanOrEqual(phone?.bottom ?? Number.POSITIVE_INFINITY);
      }
      await assertNoPageScroll(page);
    },
    { coarse: !together }
  );
}

const ARCHIVED_ROW = "[data-customer-id]";

async function openArchived(page: Page, width: number, fontPixels: number) {
  await openCustomers(page, width, fontPixels);
  await page.getByRole("tab", { name: "Arquivados" }).click();
  await expect(page.locator(ARCHIVED_ROW)).toHaveCount(ARCHIVED.length);
}

reflowTest(
  "a 1280 px o selo Arquivado e o Anonimizado terminam no mesmo x, e o círculo de iniciais segue círculo",
  async ({ page }) => {
    await openArchived(page, WIDE_WINDOW, 16);
    const rows = await rowGeometries(page, ARCHIVED_ROW);
    expect(rows.map(({ badgeText }) => badgeText)).toEqual([
      "Arquivado",
      "Anonimizado",
    ]);
    expectBadgesAtRight(rows);
    await expect(page.locator("[data-row-tile]")).toHaveCount(0);
  },
  { coarse: false }
);

for (const [width, font] of [
  [360, 16],
  [320, 20],
] as const) {
  reflowTest(
    `a ${width} px com letra de ${font} px o selo desce sob o nome, à esquerda do texto`,
    async ({ page }) => {
      await openArchived(page, width, font);
      expectBadgesBelow(await rowGeometries(page, ARCHIVED_ROW), 2);
      const list = page.getByRole("list", {
        exact: true,
        name: "Clientes arquivados",
      });
      await assertNothingClipped(list);
      await assertNoEllipsis(list.locator(ARCHIVED_ROW));
      await assertNoPageScroll(page);
    }
  );
}

reflowTest(
  "a busca sem resultado troca o texto da contagem no mesmo nó, e limpá-la o devolve",
  async ({ page }) => {
    await openCustomers(page, 360, 16);
    const count = page.locator("[data-list-count]");
    await expect(count).toHaveText(`${ACTIVE.length} clientes`);
    const node = await count.elementHandle();
    const search = page.getByLabel("Buscar cliente");
    await search.fill("zzzz sem cliente");
    await expect(
      page.getByText("Nenhum cliente com “zzzz sem cliente”.")
    ).toBeVisible();
    await expect(count).toHaveText("");
    expect(
      await node?.evaluate((element) => element.isConnected),
      "o nó da contagem é o mesmo depois da busca sem resultado"
    ).toBe(true);
    await search.fill("");
    await expect(count).toHaveText(`${ACTIVE.length} clientes`);
    expect(
      await node?.evaluate((element) => element.isConnected),
      "o nó da contagem é o mesmo depois de limpar a busca"
    ).toBe(true);
    expect(await node?.textContent()).toBe(`${ACTIVE.length} clientes`);
  }
);

const FILTER_ROW_CASES = [
  { searchWidth: null, sameLine: false, width: 360 },
  { searchWidth: null, sameLine: true, width: 760 },
  { searchWidth: 384, sameLine: true, width: 1024 },
] as const;

/** The search and the state filter as the page lays them out: boxes, and what clips the active filter tabs. */
function filterRowBoxes(page: Page) {
  return page.evaluate(() => {
    const search = document.querySelector('input[type="search"]');
    const group = search?.parentElement?.getBoundingClientRect();
    const tabs = [
      ...document.querySelectorAll('[role="tablist"] [role="tab"]'),
    ].map((tab) => ({
      clipped: (() => {
        const { left, right } = tab.getBoundingClientRect();
        for (
          let node = tab.parentElement;
          node !== null && node !== document.body;
          node = node.parentElement
        ) {
          if (getComputedStyle(node).overflowX === "visible") {
            continue;
          }
          const box = node.getBoundingClientRect();
          if (left < box.left - 0.5 || right > box.right + 0.5) {
            return true;
          }
        }
        return false;
      })(),
      text: tab.textContent ?? "",
    }));
    const list = document
      .querySelector('[role="tablist"]')
      ?.getBoundingClientRect();
    return {
      searchBottom: group?.bottom ?? 0,
      searchWidth: group?.width ?? 0,
      tabs,
      tabsTop: list?.top ?? 0,
    };
  });
}

for (const { searchWidth, sameLine, width } of FILTER_ROW_CASES) {
  reflowTest(
    `a ${width} px com letra de 16 px o filtro Ativos | Arquivados lê inteiro ${sameLine ? "na linha da busca, que cede largura" : "abaixo da busca"}`,
    async ({ page }) => {
      await openCustomers(page, width, 16);
      const row = await filterRowBoxes(page);
      expect(row.tabs.map(({ text }) => text)).toEqual([
        "Ativos",
        "Arquivados",
      ]);
      expect(
        row.tabs.filter(({ clipped }) => clipped),
        "nenhuma aba do filtro cortada por um ancestral"
      ).toEqual([]);
      if (sameLine) {
        expect(
          row.tabsTop,
          "o filtro não desce para baixo da busca"
        ).toBeLessThan(row.searchBottom);
      } else {
        expect(
          row.tabsTop,
          "o filtro empilha abaixo da busca"
        ).toBeGreaterThanOrEqual(row.searchBottom);
      }
      if (searchWidth !== null) {
        expect(row.searchWidth).toBeCloseTo(searchWidth, 0);
      }
      await assertNoPageScroll(page);
    }
  );
}

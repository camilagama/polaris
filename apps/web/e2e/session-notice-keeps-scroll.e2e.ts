/// <reference lib="dom" />
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { openNewCategory, openRenameCategory } from "./categories-dialog";
import { WORKER_MARK } from "./worker-mark";

/**
 * O aviso "Sua sessão acabou" em Categorias, numa tela de celular baixa: com a janela aberta ele chega sem mexer na
 * rolagem da página; numa ação de linha ele fica na tela e com o foco.
 */
const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const NOW = new Date("2026-10-14T12:00:00-03:00");
const STAMP = NOW.toISOString();
const LIST_END = "Categoria 40";

const rpc = (json: unknown, status = 200) => ({
  body: JSON.stringify({ json, meta: [] }),
  contentType: "application/json",
  headers: { ...WORKER_MARK },
  status,
});
const unauthorized = rpc(
  {
    code: "UNAUTHORIZED",
    data: undefined,
    defined: false,
    message: "Unauthorized",
    status: 401,
  },
  401
);
const category = (index: number) => ({
  archivedAt: null,
  createdAt: STAMP,
  deletedAt: null,
  id: `0199c2d0-0000-7000-8000-${String(index).padStart(12, "0")}`,
  name: `Categoria ${index}`,
  organizationId: ORGANIZATION.id,
  status: "active",
  updatedAt: STAMP,
});

/** A long list; every command is refused for lack of a session. */
async function openCategories(page: Page, height: number) {
  let alive = true;
  await page.setViewportSize({ height, width: 390 });
  await page.clock.setFixedTime(NOW);
  await page.route("**/api/auth/get-session", (route) =>
    route.fulfill({
      body: JSON.stringify(
        alive ? { session: { id: "s" }, user: { id: "u" } } : null
      ),
      contentType: "application/json",
      headers: { ...WORKER_MARK },
    })
  );
  await page.route("**/rpc/**", (route) => {
    const procedure = new URL(route.request().url()).pathname.replace(
      "/rpc/",
      ""
    );
    if (procedure === "organization/listMine") {
      return route.fulfill(rpc({ organizations: [ORGANIZATION] }));
    }
    if (procedure === "category/list") {
      return route.fulfill(
        rpc({
          categories: Array.from({ length: 40 }, (_, i) => category(i + 1)),
        })
      );
    }
    if (procedure.startsWith("category/")) {
      alive = false;
      return route.fulfill(unauthorized);
    }
    return route.abort("internetdisconnected");
  });
  await page.goto("/categories");
  await expect(
    page.getByRole("button", { exact: true, name: "Nova categoria" })
  ).toBeVisible();
}

const scrollY = (page: Page) => page.evaluate(() => window.scrollY);
const sessionNotice = (page: Page) =>
  page.locator('[data-notice="session-ended"]');
const refusal = (scope: Page | Locator) =>
  scope.getByRole("alert").filter({ hasText: "A categoria não foi alterada." });

/** On the screen from top to bottom, under neither the header nor the bottom bar. */
const uncovered = (locator: Locator) =>
  locator.evaluate((element) => {
    const { bottom, left, top, width } = element.getBoundingClientRect();
    return [top + 1, bottom - 1].every((y) =>
      element.contains(document.elementFromPoint(left + width / 2, y))
    );
  });

const WINDOWS = [
  { from: 14, open: openNewCategory, title: "janela de nova categoria" },
  { from: 900, open: openNewCategory, title: "janela de nova categoria" },
  {
    from: 900,
    open: (page: Page) => openRenameCategory(page, LIST_END),
    title: "janela de edição do fim da lista",
  },
];

for (const { from, open, title } of WINDOWS) {
  test(`${title}, página em ${from} px: o aviso chega sem mudar a rolagem`, async ({
    page,
  }) => {
    await openCategories(page, 420);
    const dialog = await open(page);
    const field = dialog.getByLabel("Nome da categoria");
    await field.fill("Acessórios");
    await page.evaluate((top) => window.scrollTo(0, top), from);
    expect(await scrollY(page)).toBe(from);

    await field.press("Enter");

    await expect(sessionNotice(page)).toBeAttached();
    await expect(refusal(dialog)).toBeVisible();
    await expect(field).toBeFocused();
    await expect(field).toHaveValue("Acessórios");
    await expect.poll(() => scrollY(page)).toBe(from);
  });
}

async function archive(page: Page, name: string) {
  await page.getByRole("button", { name: `Mais ações para ${name}` }).click();
  await page.getByRole("menuitem", { exact: true, name: "Arquivar" }).click();
}

async function expectNoticeHeld(page: Page) {
  const notice = sessionNotice(page);
  // the refusal of the row is drawn after the notice: only then is the final place of the page known
  await expect(refusal(page)).toBeAttached();
  await expect(notice).toBeFocused();
  await expect.poll(() => uncovered(notice)).toBe(true);
  await expect(
    notice.getByRole("button", { name: "Entrar de novo" })
  ).toBeInViewport({ ratio: 1 });
}

test("ação de linha numa tela de 420 px: o aviso fica na tela, com o foco", async ({
  page,
}) => {
  await openCategories(page, 420);
  await archive(page, LIST_END);

  await expectNoticeHeld(page);
});

// at 500 px the two fit only if the page is not left at its very top
for (const height of [500, 640]) {
  test(`ação de linha numa tela de ${height} px: o aviso e a caixa de erro ficam na tela`, async ({
    page,
  }) => {
    await openCategories(page, height);
    await archive(page, LIST_END);

    await expectNoticeHeld(page);
    await expect.poll(() => uncovered(refusal(page))).toBe(true);
  });
}

test("outra ação recusada, com o aviso já na página, volta a ele", async ({
  page,
}) => {
  await openCategories(page, 420);
  await archive(page, "Categoria 39");
  await expectNoticeHeld(page);

  await archive(page, LIST_END);

  await expectNoticeHeld(page);
});

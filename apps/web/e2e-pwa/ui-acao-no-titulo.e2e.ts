/// <reference lib="dom" />
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { PHONE_QUERY } from "../src/lib/breakpoints";
import { SCREENS, VIEWPORTS } from "./ui-screens";

/**
 * The main action of a screen sits on the line of its title: at the right of it from 760 px, right
 * under it and as wide as the screen below 760 px, before any card and never inside one. It is the first control after
 * the title (and after the "Sobre {título}" (i) of it, when there is one) in the tab order. "Importar planilha" is the
 * outline button beside "Novo produto" on the wide screen and, on a phone, sits right under it, so the same action
 * does not move to the end of a long list. The create button is 44 px with touch below 760 px and the common control
 * from 760 px (32 with a mouse, 36 with touch).
 */
const LINE_GAP = 16;

const HEIGHT = { phone: 44, wideMouse: 32, wideTouch: 36 } as const;

/** A tab's title on a phone is centered in the row of the arrow (the height of a control), taller than the title's own box. */
const ARROW_ROW_SLACK = 8;

/** The tab already names the screen, so its (i) sits on the header of the list and not on the title line. */
const ABOUT_ON_THE_LIST = new Set(["Formas de receber"]);

/** From 760 px the create button of these screens is on the line of the list's filter, not on the title line. */
const ACTION_ON_THE_FILTER_LINE = new Set(["Formas de receber"]);

const ACTIONS = [
  {
    action: "Novo cliente",
    hasAbout: false,
    heading: "Clientes",
    screen: "clientes lista",
  },
  {
    action: "Novo produto",
    hasAbout: false,
    heading: "Produtos",
    screen: "produtos lista",
  },
  {
    action: "Nova despesa",
    hasAbout: true,
    heading: "Despesas",
    screen: "despesas lista",
  },
  {
    action: "Nova forma de receber",
    hasAbout: true,
    heading: "Formas de receber",
    screen: "perfis de pagamento lista",
  },
] as const;

/** The layout line is the width (`PHONE_QUERY` is its complement), never the pointer. */
const MIN_WIDTH_REM = /min-width: ([\d.]+)rem/;
const WIDE_FROM = (() => {
  const rem = MIN_WIDTH_REM.exec(PHONE_QUERY)?.[1];
  if (rem === undefined) {
    throw new Error(`PHONE_QUERY sem min-width em rem: ${PHONE_QUERY}`);
  }
  return Number(rem) * 16;
})();

const CONTEXTS = [
  { name: "1280 com mouse", touch: false, viewport: VIEWPORTS["1280"] },
  { name: "360 com toque", touch: true, viewport: VIEWPORTS["360"] },
] as const;

/** A tablet: touch with the width of a mouse screen, so the line of the filter holds by width and not by pointer. */
const TABLET = {
  name: "1024 com toque",
  touch: true,
  viewport: VIEWPORTS["1024"],
} as const;

interface Geometry {
  afterTitleInTabOrder: boolean;
  beforeAnyCard: boolean;
  button: { bottom: number; left: number; right: number; top: number };
  inCard: boolean;
  inTab: boolean;
  title: { bottom: number; left: number; right: number; top: number };
  viewportWidth: number;
}

function geometryOf(
  page: Page,
  action: string,
  heading: string
): Promise<Geometry> {
  return page.evaluate(
    ([name, headingText]) => {
      const everything = [...document.querySelectorAll("*")];
      const precedes = (first: Element, second: Element) =>
        everything.indexOf(first) < everything.indexOf(second);
      // a tab of Configurações on a phone draws its title as an h2 on the arrow's line
      const title = [...document.querySelectorAll("h1, h2")].find(
        (candidate) => candidate.textContent?.trim() === headingText
      ) as HTMLElement;
      const button = [...document.querySelectorAll("button")].find(
        (candidate) => candidate.textContent?.trim() === name
      ) as HTMLElement;
      const card = document.querySelector('[data-slot="card"]');
      const box = (element: Element) => {
        const { bottom, left, right, top } = element.getBoundingClientRect();
        return { bottom, left, right, top };
      };
      const next = [
        ...document.querySelectorAll<HTMLElement>("button, a[href], input"),
      ].find(
        (control) =>
          !control.hasAttribute("disabled") &&
          control.getAttribute("aria-label") !== `Sobre ${headingText}` &&
          precedes(title, control)
      );
      return {
        afterTitleInTabOrder: next === button,
        beforeAnyCard: card === null || precedes(button, card),
        button: box(button),
        inCard: button.closest('[data-slot="card"]') !== null,
        inTab: button.closest('[role="tabpanel"]') !== null,
        title: box(title),
        viewportWidth: innerWidth,
      };
    },
    [action, heading] as const
  );
}

test.beforeEach(({ browserName }, testInfo) => {
  test.skip(
    browserName !== "chromium" || testInfo.project.name !== "chromium-desktop",
    "the matrix sets its own viewports and touch"
  );
});

for (const { action, hasAbout, heading, screen: screenName } of ACTIONS) {
  const screen = SCREENS.find((candidate) => candidate.name === screenName);
  const contexts = ACTION_ON_THE_FILTER_LINE.has(heading)
    ? [...CONTEXTS, TABLET]
    : CONTEXTS;
  for (const context of contexts) {
    test.describe(`${screenName} · ${context.name}`, () => {
      test.use({
        hasTouch: context.touch,
        isMobile: context.touch,
        viewport: context.viewport,
      });

      const onFilterLine =
        ACTION_ON_THE_FILTER_LINE.has(heading) &&
        context.viewport.width >= WIDE_FROM;
      if (onFilterLine) {
        test(`${action} fica na linha de "Incluir arquivados", à direita, e o (i) no cabeçalho da lista`, async ({
          page,
        }) => {
          await screen?.open(page, page.context());
          const row = await page.evaluate((name) => {
            const box = (element: Element) => {
              const { bottom, left, right, top } =
                element.getBoundingClientRect();
              return { bottom, left, right, top };
            };
            const button = [...document.querySelectorAll("button")].find(
              (candidate) => candidate.textContent?.trim() === name
            ) as HTMLElement;
            const label = [...document.querySelectorAll("label")].find(
              (candidate) =>
                candidate.textContent?.trim() === "Incluir arquivados"
            ) as HTMLElement;
            return {
              button: box(button),
              height: button.getBoundingClientRect().height,
              inCard: button.closest('[data-slot="card"]') !== null,
              label: box(label),
              viewportWidth: innerWidth,
            };
          }, action);
          expect(row.inCard, "dentro de um cartão").toBe(false);
          expect(row.height, "a altura comum").toBe(
            context.touch ? HEIGHT.wideTouch : HEIGHT.wideMouse
          );
          const buttonMiddle = (row.button.top + row.button.bottom) / 2;
          expect(
            buttonMiddle,
            "o botão no meio vertical de Incluir arquivados"
          ).toBeGreaterThan(row.label.top);
          expect(buttonMiddle).toBeLessThan(row.label.bottom);
          expect(row.button.left, "à direita do filtro").toBeGreaterThan(
            row.label.right
          );
          expect(row.button.right, "na borda direita").toBeGreaterThan(
            row.viewportWidth / 2
          );
          await expect(
            page
              .getByRole("heading", {
                level: 2,
                name: "Formas de receber cadastradas",
              })
              .locator("xpath=..")
              .getByRole("button", { exact: true, name: `Sobre ${heading}` }),
            "o (i) no cabeçalho de Formas de receber cadastradas"
          ).toBeVisible();
          await page
            .getByRole("checkbox", { name: "Incluir arquivados" })
            .focus();
          await page.keyboard.press("Tab");
          await expect(
            page.getByRole("button", { exact: true, name: action }),
            "o primeiro Tab depois de Incluir arquivados vai ao botão"
          ).toBeFocused();
        });
        return;
      }

      test(`${action} fica na linha do título, fora de cartão`, async ({
        page,
      }) => {
        expect(
          screen,
          `a tela "${screenName}" não está em SCREENS`
        ).toBeDefined();
        await screen?.open(page, page.context());
        const shape = await geometryOf(page, action, heading);
        expect(shape.inCard, "dentro de um cartão").toBe(false);
        expect(shape.beforeAnyCard, "depois de um cartão").toBe(true);
        expect(shape.afterTitleInTabOrder, "logo depois do título no Tab").toBe(
          true
        );
        await page.getByRole("heading", { exact: true, name: heading }).click();
        const aboutButton = page.getByRole("button", {
          exact: true,
          name: `Sobre ${heading}`,
        });
        if (hasAbout) {
          await expect(aboutButton, "o (i) da tela").toBeVisible();
          if (!ABOUT_ON_THE_LIST.has(heading)) {
            await page.keyboard.press("Tab");
            await expect(
              aboutButton,
              "o primeiro Tab depois do título vai ao (i) dele"
            ).toBeFocused();
          }
        } else {
          await expect(aboutButton, "sem (i) no título").toHaveCount(0);
        }
        await page.keyboard.press("Tab");
        if (shape.inTab) {
          // a screen drawn as a tab has its panel, focusable, between the title above the tabs and the action
          await expect(
            page.getByRole("tabpanel"),
            "o Tab vai primeiro ao painel"
          ).toBeFocused();
          await page.keyboard.press("Tab");
        }
        await expect(
          page.getByRole("button", { exact: true, name: action }),
          "o primeiro Tab depois do título (e do (i) dele)"
        ).toBeFocused();
        expect(shape.button.top).toBeLessThanOrEqual(
          shape.title.bottom + LINE_GAP + (shape.inTab ? ARROW_ROW_SLACK : 0)
        );
        const wideHeight = context.touch ? HEIGHT.wideTouch : HEIGHT.wideMouse;
        expect(shape.button.bottom - shape.button.top, "a altura").toBe(
          context.viewport.width < WIDE_FROM ? HEIGHT.phone : wideHeight
        );
        if (context.viewport.width < WIDE_FROM) {
          expect(shape.button.top, "abaixo do título").toBeGreaterThanOrEqual(
            shape.title.bottom - 1
          );
          expect(
            shape.button.right - shape.button.left,
            "largura da tela"
          ).toBeGreaterThan(shape.viewportWidth - 48);
        } else {
          expect(shape.button.left, "à direita do título").toBeGreaterThan(
            shape.title.right
          );
          expect(shape.button.right, "na borda direita").toBeGreaterThan(
            shape.viewportWidth / 2
          );
        }
      });
    });
  }
}

const PRODUCTS = SCREENS.find(
  (candidate) => candidate.name === "produtos lista"
);
const importButton = (page: Page) =>
  page.getByRole("button", { name: "Importar planilha" });

test.describe("Importar planilha · 1280 com mouse", () => {
  test.use({ hasTouch: false, viewport: VIEWPORTS["1280"] });

  test("é o botão de contorno ao lado de Novo produto, na mesma linha", async ({
    page,
  }) => {
    await PRODUCTS?.open(page, page.context());
    const shape = await geometryOf(page, "Novo produto", "Produtos");
    const box = await importButton(page).boundingBox();
    expect(box).not.toBeNull();
    const imported = box as NonNullable<typeof box>;
    expect(Math.abs(imported.y - shape.button.top)).toBeLessThanOrEqual(2);
    expect(imported.x + imported.width).toBeLessThanOrEqual(shape.button.left);
  });
});

test.describe("Importar planilha · 360 com toque", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: VIEWPORTS["360"] });

  test("fica logo sob Novo produto, antes da lista, e abre com um toque", async ({
    page,
  }) => {
    await PRODUCTS?.open(page, page.context());
    const shape = await geometryOf(page, "Novo produto", "Produtos");
    const box = await importButton(page).boundingBox();
    expect(box).not.toBeNull();
    const imported = box as NonNullable<typeof box>;
    expect(
      imported.y,
      "o botão de importar não vem antes do Novo produto"
    ).toBeGreaterThanOrEqual(shape.button.bottom);
    expect(
      imported.y,
      "o botão de importar está colado embaixo do Novo produto"
    ).toBeLessThanOrEqual(shape.button.bottom + LINE_GAP);
    await importButton(page).tap();
    await expect(
      page.getByRole("dialog", { name: "Importar planilha" })
    ).toBeVisible();
  });
});

test.describe("Nova despesa · a partir de outra parte da tela", () => {
  test.use({ hasTouch: false, viewport: VIEWPORTS["1280"] });

  test("volta para Lançamentos e abre o formulário, com o resultado à vista", async ({
    page,
  }) => {
    const screen = SCREENS.find(
      (candidate) => candidate.name === "despesas lista"
    );
    await screen?.open(page, page.context());
    await page.getByRole("tab", { name: "Recorrentes" }).click();
    await expect(
      page.getByRole("tab", { name: "Recorrentes" })
    ).toHaveAttribute("aria-selected", "true");
    await page
      .getByRole("button", { exact: true, name: "Nova despesa" })
      .click();
    await expect(
      page.getByRole("dialog", { name: "Nova despesa" })
    ).toBeVisible();
    await expect(
      page.locator('[role="tab"]', { hasText: "Lançamentos" })
    ).toHaveAttribute("aria-selected", "true");
  });
});

/// <reference lib="dom" />
import type { Page } from "@playwright/test";
import { chromium, expect, test } from "@playwright/test";
import { PWA_ORIGIN } from "../e2e/run-settings";
import { SCREENS, VIEWPORTS } from "./ui-screens";

/**
 * The header of a screen is one piece on Início, Resultado, Metas and Estoque: the text of support (the time of the
 * read) is beside the title, "Atualizar" is the verb alone (an icon under 760 px), the controls of the line have the
 * same height and one center, and the title of Início does not leave the time alone on its second line. The top of the
 * content under the panel is proved on the real shell, in `e2e/shell-recuo-de-cima.e2e.ts`.
 */
const RESULT_SCREEN = "resultado mês incompleto e gráfico de vendas";
const SAME_ROW_CENTER = 8;
const SAME_HEIGHT = 0.5;
const TIME_IN_THE_BUTTON = /atualizado/i;
const UPDATED_NOTE = /^Atualizado às \d{2}:\d{2}$/;

const openScreen = async (page: Page, name: string) => {
  const screen = SCREENS.find((candidate) => candidate.name === name);
  expect(screen, `a tela "${name}" não está em SCREENS`).toBeDefined();
  await screen?.open(page, page.context());
};

test.beforeEach(({ browserName }, testInfo) => {
  test.skip(
    browserName !== "chromium" || testInfo.project.name !== "chromium-desktop",
    "the matrix sets its own viewports and touch"
  );
});

const PHONES = [
  { name: "360 com toque", viewport: VIEWPORTS["360"] },
  { name: "320 com toque", viewport: VIEWPORTS["320"] },
] as const;

for (const phone of PHONES) {
  test.describe(`Estoque · o ícone de atualizar na linha do título · ${phone.name}`, () => {
    test.use({ hasTouch: true, isMobile: true, viewport: phone.viewport });

    test("é só o ícone, no fim da linha do título, e não uma linha de largura toda", async ({
      page,
    }) => {
      await openScreen(page, "estoque lista");
      const shape = await page.evaluate(() => {
        const title = [...document.querySelectorAll("h1")].find(
          (candidate) => candidate.textContent?.trim() === "Estoque"
        ) as HTMLElement;
        const button = [
          ...document.querySelectorAll<HTMLElement>("main button"),
        ].find(
          (candidate) =>
            candidate.textContent?.trim() === "Atualizar" &&
            candidate.getBoundingClientRect().height > 0
        ) as HTMLElement;
        const box = (element: Element) => element.getBoundingClientRect();
        return {
          button: {
            bottom: box(button).bottom,
            height: box(button).height,
            right: box(button).right,
            top: box(button).top,
            width: box(button).width,
          },
          inActions: button.closest("[data-title-actions]") !== null,
          title: { bottom: box(title).bottom, top: box(title).top },
          viewportWidth: innerWidth,
        };
      });
      expect(shape.inActions, "não ocupa a fileira de ações").toBe(false);
      expect(shape.button.width, "só o ícone").toBeLessThanOrEqual(
        shape.button.height + SAME_HEIGHT
      );
      expect(shape.button.right).toBeLessThanOrEqual(shape.viewportWidth);
      expect(
        shape.button.top,
        "começa na altura do título, não abaixo dele"
      ).toBeLessThan(shape.title.bottom);
    });
  });
}

test.describe("Estoque · o ícone de atualizar na linha do título · 1280 com mouse", () => {
  test.use({ hasTouch: false, viewport: VIEWPORTS["1280"] });

  test("fica à direita do título, na mesma linha", async ({ page }) => {
    await openScreen(page, "estoque lista");
    const title = page.getByRole("heading", { level: 1, name: "Estoque" });
    const button = page
      .getByRole("main")
      .getByRole("button", { exact: true, name: "Atualizar" });
    const titleBox = await title.boundingBox();
    const buttonBox = await button.boundingBox();
    expect(buttonBox?.x ?? 0).toBeGreaterThan(
      (titleBox?.x ?? 0) + (titleBox?.width ?? 0)
    );
    const titleMiddle = (titleBox?.y ?? 0) + (titleBox?.height ?? 0) / 2;
    const buttonMiddle = (buttonBox?.y ?? 0) + (buttonBox?.height ?? 0) / 2;
    expect(Math.abs(titleMiddle - buttonMiddle)).toBeLessThanOrEqual(
      SAME_ROW_CENTER
    );
  });
});

for (const context of [
  { name: "1280 com mouse", touch: false, viewport: VIEWPORTS["1280"] },
  { name: "360 com toque", touch: true, viewport: VIEWPORTS["360"] },
] as const) {
  test.describe(`Resultado · o horário é texto ao lado do título · ${context.name}`, () => {
    test.use({
      hasTouch: context.touch,
      isMobile: context.touch,
      viewport: context.viewport,
    });

    test("o botão não traz o horário e o texto de apoio está na linha do título", async ({
      page,
    }) => {
      await openScreen(page, RESULT_SCREEN);
      await expect(
        page.getByRole("button", { name: TIME_IN_THE_BUTTON })
      ).toHaveCount(0);
      const note = page.locator("[data-title-note]");
      await expect(note).toHaveText(UPDATED_NOTE);
      const title = page.getByRole("heading", { level: 1, name: "Resultado" });
      const titleBox = await title.boundingBox();
      const noteBox = await note.boundingBox();
      expect(
        Math.abs((noteBox?.y ?? 0) - (titleBox?.y ?? 0)),
        "o apoio começa na linha do título"
      ).toBeLessThanOrEqual(titleBox?.height ?? 0);
      expect(noteBox?.x ?? 0).toBeGreaterThan(titleBox?.x ?? 0);
    });
  });
}

test.describe("Início · os controles da linha do título · 1280 com mouse", () => {
  test.use({ hasTouch: false, viewport: VIEWPORTS["1280"] });

  test("período, Atualizar e Nova venda têm a mesma altura e o mesmo centro", async ({
    page,
  }) => {
    await openScreen(page, "início com vendas");
    const boxes = await page.evaluate(() => {
      const box = (element: Element) => {
        const { height, top } = element.getBoundingClientRect();
        return { height, middle: top + height / 2 };
      };
      const period = document.querySelector(
        "[data-home-period-picker] button"
      ) as HTMLElement;
      const refresh = [
        ...document.querySelectorAll<HTMLElement>("main button"),
      ].find(
        (candidate) =>
          candidate.textContent?.trim() === "Atualizar" &&
          candidate.getBoundingClientRect().height > 0
      );
      const newSale = document.querySelector(
        'main a[href="/sales"]'
      ) as HTMLElement;
      return [period, refresh, newSale].map((element) =>
        element ? box(element) : null
      );
    });
    for (const box of boxes) {
      expect(box, "os três controles estão na linha").not.toBeNull();
    }
    const [period, refresh, newSale] = boxes;
    expect(refresh?.height).toBeCloseTo(period?.height ?? 0, 0);
    expect(newSale?.height).toBeCloseTo(period?.height ?? 0, 0);
    expect(
      Math.abs((refresh?.middle ?? 0) - (period?.middle ?? 0))
    ).toBeLessThan(SAME_HEIGHT);
    expect(
      Math.abs((newSale?.middle ?? 0) - (period?.middle ?? 0))
    ).toBeLessThan(SAME_HEIGHT);
  });
});

for (const phone of PHONES) {
  test.describe(`Início · a hora não fica sozinha na segunda linha · ${phone.name}`, () => {
    test.use({ hasTouch: true, isMobile: true, viewport: phone.viewport });

    test('"às" e a hora ficam na mesma linha', async ({ page }) => {
      await openScreen(page, "início com vendas");
      const lines = await page.evaluate(() => {
        const line = document.querySelector("#home-updated") as HTMLElement;
        const node = [...line.childNodes].find(
          (child) => child.nodeType === Node.TEXT_NODE
        ) as Text;
        const text = node.data;
        const start = text.indexOf("às");
        const range = document.createRange();
        range.setStart(node, start);
        range.setEnd(node, text.length);
        return {
          tied: text.includes("às "),
          tops: [...range.getClientRects()].map((rect) => Math.round(rect.top)),
        };
      });
      expect(lines.tied, "espaço sem quebra entre 'às' e a hora").toBe(true);
      expect(new Set(lines.tops).size, "uma linha só").toBe(1);
    });
  });
}

const SCROLLBAR = 15;
const WITH_SCROLLBAR = 760 - SCROLLBAR;

/** The window of a browser with the scrollbar on (the headless default hides it), as a person at 760 px sees it. */
const openWithScrollbar = async (colorScheme: "light" | "dark") => {
  const browser = await chromium.launch({
    ignoreDefaultArgs: ["--hide-scrollbars"],
  });
  const context = await browser.newContext({
    baseURL: PWA_ORIGIN,
    colorScheme,
    hasTouch: false,
    viewport: VIEWPORTS["760"],
  });
  return { browser, context, page: await context.newPage() };
};

for (const colorScheme of ["light", "dark"] as const) {
  test(`Início · o h1 fica numa linha com 745 px de conteúdo · ${colorScheme}`, async () => {
    const { browser, context, page } = await openWithScrollbar(colorScheme);
    try {
      await openScreen(page, "início com vendas");
      const shape = await page.evaluate(() => {
        const title = [...document.querySelectorAll("h1")].find(
          (candidate) => candidate.textContent?.trim() === "Início"
        ) as HTMLElement;
        const text = title.firstChild as Text;
        const range = document.createRange();
        range.selectNodeContents(text);
        const picker = document.querySelector(
          "[data-home-period-picker]"
        ) as HTMLElement;
        const controls = [
          picker,
          ...[...document.querySelectorAll<HTMLElement>("main button")].filter(
            (candidate) =>
              candidate.textContent?.trim() === "Atualizar" &&
              candidate.getBoundingClientRect().height > 0
          ),
          document.querySelector('main a[href="/sales"]') as HTMLElement,
        ];
        const note = document.querySelector("#home-updated") as HTMLElement;
        return {
          actionsBottom: Math.max(
            ...controls.map((control) => control.getBoundingClientRect().bottom)
          ),
          actionsLeft: picker.getBoundingClientRect().left,
          actionsRight: Math.max(
            ...controls.map((control) => control.getBoundingClientRect().right)
          ),
          noteTop: note.getBoundingClientRect().top,
          clientWidth: document.documentElement.clientWidth,
          lines: new Set([...range.getClientRects()].map((rect) => rect.top))
            .size,
          scrollWidth: document.documentElement.scrollWidth,
          titleRight: title.getBoundingClientRect().right,
          titleText: text.data,
        };
      });
      expect(
        shape.clientWidth,
        "a barra de rolagem de 15 px está na janela"
      ).toBe(WITH_SCROLLBAR);
      expect(shape.titleText).toBe("Início");
      expect(shape.lines, "uma linha só").toBe(1);
      expect(shape.scrollWidth, "sem rolagem horizontal").toBeLessThanOrEqual(
        shape.clientWidth
      );
      expect(shape.titleRight).toBeLessThanOrEqual(shape.actionsLeft);
      expect(
        shape.actionsRight,
        "as ações descem, não saem da janela"
      ).toBeLessThanOrEqual(shape.clientWidth);
      expect(
        shape.noteTop,
        "a linha de apoio fica abaixo das ações"
      ).toBeGreaterThanOrEqual(shape.actionsBottom);
    } finally {
      await context.close();
      await browser.close();
    }
  });
}

const BIG_LETTER = 20;

test.describe("Estoque · ordem do foco e letra grande", () => {
  test.describe("1280 com mouse", () => {
    test.use({ hasTouch: false, viewport: VIEWPORTS["1280"] });

    test("título, o (i) dele e o ícone de atualizar, nessa ordem", async ({
      page,
    }) => {
      await openScreen(page, "estoque lista");
      await page
        .getByRole("heading", { exact: true, level: 1, name: "Estoque" })
        .click();
      await page.keyboard.press("Tab");
      await expect(
        page.getByRole("button", { exact: true, name: "Sobre Estoque" })
      ).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(page.locator(":focus")).toHaveAccessibleName("Atualizar");
    });
  });

  test.describe("320 com toque e a letra a 20 px", () => {
    test.use({
      hasTouch: true,
      isMobile: true,
      viewport: VIEWPORTS["320"],
    });

    test("o ícone e o título ficam dentro da janela, sem rolagem lateral", async ({
      page,
    }) => {
      await openScreen(page, "estoque lista");
      await page.evaluate((pixels) => {
        document.documentElement.style.fontSize = `${pixels}px`;
      }, BIG_LETTER);
      const shape = await page.evaluate(() => {
        const button = [
          ...document.querySelectorAll<HTMLElement>("main button"),
        ].find(
          (candidate) =>
            candidate.textContent?.trim() === "Atualizar" &&
            candidate.getBoundingClientRect().height > 0
        ) as HTMLElement;
        const title = [...document.querySelectorAll("h1")].find(
          (candidate) => candidate.textContent?.trim() === "Estoque"
        ) as HTMLElement;
        return {
          buttonLeft: button.getBoundingClientRect().left,
          buttonRight: button.getBoundingClientRect().right,
          scrollWidth: document.documentElement.scrollWidth,
          titleRight: title.getBoundingClientRect().right,
          viewportWidth: innerWidth,
        };
      });
      expect(shape.scrollWidth).toBeLessThanOrEqual(shape.viewportWidth);
      expect(shape.buttonLeft).toBeGreaterThanOrEqual(0);
      expect(shape.buttonRight).toBeLessThanOrEqual(shape.viewportWidth);
      expect(shape.titleRight).toBeLessThanOrEqual(shape.buttonLeft);
    });
  });
});

/// <reference lib="dom" />
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { SCREENS, VIEWPORTS } from "./ui-screens";

/**
 * A date inside a form or dialog is a field control: with touch it is as tall as the text field beside it (44 px) and
 * draws that field's border; with a mouse it stays 32 px. A date in a bar or on the title line (the period of Histórico
 * and of Resultado) is still the plain outline button: 36 px with touch, 32 with a mouse.
 */
const FIELD_TOUCH = 44;
const FIELD_MOUSE = 32;
const BAR_TOUCH = 36;
const BAR_MOUSE = 32;
const PERIOD_BUTTON = /^Período/;
const GOAL_PERIOD_BUTTON = /^Período da meta,/;
const EMPTY_PERIOD_NAME = /Escolher período$/;
const COMPETENCE_BUTTON = /^Data de competência,/;

const CONTEXTS = [
  { name: "1280 com mouse", touch: false, viewport: VIEWPORTS["1280"] },
  { name: "360 com toque", touch: true, viewport: VIEWPORTS["360"] },
  { name: "320 com toque", touch: true, viewport: VIEWPORTS["320"] },
] as const;

const screenOf = (name: string) => {
  const found = SCREENS.find((candidate) => candidate.name === name);
  expect(found, `a tela "${name}" não está em SCREENS`).toBeDefined();
  return found as NonNullable<typeof found>;
};

interface Look {
  borderColor: string;
  borderWidth: string;
  height: number;
}

function lookOf(target: Locator): Promise<Look> {
  return target.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      borderColor: style.borderTopColor,
      borderWidth: style.borderTopWidth,
      height: element.getBoundingClientRect().height,
    };
  });
}

/** The box a text field draws: the group around its `<input>`, which holds the border and the height. */
const groupOf = (input: Locator) =>
  input.locator("xpath=ancestor::*[@data-slot='input-group'][1]");

interface FormCase {
  dateButton: (page: Page) => Locator;
  neighbour: (page: Page) => Locator;
  screen: string;
}

const FORMS: readonly FormCase[] = [
  {
    dateButton: (page) =>
      page
        .getByRole("dialog")
        .getByRole("button", { name: GOAL_PERIOD_BUTTON }),
    neighbour: (page) => groupOf(page.locator("#goal-create-name")),
    screen: "resultado nova meta com erro",
  },
  {
    dateButton: (page) =>
      page.getByRole("dialog").getByRole("button", { name: COMPETENCE_BUTTON }),
    neighbour: (page) =>
      groupOf(
        page.getByRole("dialog").getByRole("textbox", { name: "Favorecido" })
      ),
    screen: "despesas erros nos campos",
  },
];

/**
 * The color a design token resolves to, read the way the browser computes a border: `--input` is what the date button
 * draws at rest and `--destructive` what `aria-invalid` must win with.
 */
function tokenColor(page: Page, token: "--destructive" | "--input") {
  return page.evaluate((name) => {
    const probe = document.createElement("div");
    probe.style.borderColor = `var(${name})`;
    probe.style.borderStyle = "solid";
    document.body.append(probe);
    const color = getComputedStyle(probe).borderTopColor;
    probe.remove();
    return color;
  }, token);
}

const BARS: readonly {
  button: (page: Page) => Locator;
  name: string;
  screen: string;
}[] = [
  {
    button: (page) =>
      page.locator(
        'search[aria-label="Filtrar vendas"] button[aria-label^="Período"]'
      ),
    name: "Histórico",
    screen: "histórico lista",
  },
  {
    button: (page) =>
      page.locator("main").getByRole("button", { name: PERIOD_BUTTON }),
    name: "Resultado",
    screen: "resultado mês incompleto e gráfico de vendas",
  },
];

test.beforeEach(({ browserName }, testInfo) => {
  test.skip(
    browserName !== "chromium" || testInfo.project.name !== "chromium-desktop",
    "the matrix sets its own viewports and touch"
  );
});

for (const context of CONTEXTS) {
  test.describe(`data em formulário · ${context.name}`, () => {
    test.use({
      hasTouch: context.touch,
      isMobile: context.touch,
      viewport: context.viewport,
    });

    for (const form of FORMS) {
      test(`${form.screen}: o botão da data tem a altura e a borda do campo ao lado`, async ({
        page,
      }) => {
        await screenOf(form.screen).open(page, page.context());
        const date = await lookOf(form.dateButton(page));
        const field = await lookOf(form.neighbour(page));
        expect(date.height, "altura do botão da data").toBe(
          context.touch ? FIELD_TOUCH : FIELD_MOUSE
        );
        expect(field.height, "altura do campo ao lado").toBe(date.height);
        expect(date.borderColor, "cor da borda").toBe(field.borderColor);
        expect(date.borderWidth, "espessura da borda").toBe(field.borderWidth);
      });
    }

    test("resultado nova meta com erro: o período sem escolha mantém a borda vermelha do campo", async ({
      page,
    }) => {
      await screenOf("resultado nova meta com erro").open(page, page.context());
      const dialog = page.getByRole("dialog");
      const period = dialog.getByRole("button", { name: GOAL_PERIOD_BUTTON });
      await expect(period, "o período começa escolhido").not.toHaveAttribute(
        "aria-invalid",
        "true"
      );
      await period.click();
      await page.getByRole("button", { exact: true, name: "Limpar" }).click();
      await expect(period).toHaveAccessibleName(EMPTY_PERIOD_NAME);
      await dialog.getByRole("button", { name: "Criar meta" }).click();
      await expect(period, "o período vazio é inválido").toHaveAttribute(
        "aria-invalid",
        "true"
      );
      const [destructive, rest] = await Promise.all([
        tokenColor(page, "--destructive"),
        tokenColor(page, "--input"),
      ]);
      expect(destructive, "o vermelho e a borda de repouso diferem").not.toBe(
        rest
      );
      await expect
        .poll(async () => (await lookOf(period)).borderColor, {
          message: "cor da borda do período em erro",
        })
        .toBe(destructive);
      const date = await lookOf(period);
      const field = await lookOf(groupOf(page.locator("#goal-create-name")));
      expect(date.borderWidth, "espessura da borda").toBe(field.borderWidth);
    });

    for (const bar of BARS) {
      test(`${bar.name}: o período continua o botão comum da barra`, async ({
        page,
      }) => {
        await screenOf(bar.screen).open(page, page.context());
        const { height } = await lookOf(bar.button(page));
        expect(height, "altura do período").toBe(
          context.touch ? BAR_TOUCH : BAR_MOUSE
        );
      });
    }
  });
}

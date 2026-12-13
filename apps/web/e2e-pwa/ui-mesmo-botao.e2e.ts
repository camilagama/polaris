/// <reference lib="dom" />
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { SCREENS, VIEWPORTS } from "./ui-screens";

/**
 * The same action is the same button: the secondary action of a card ("Ver o que falta") is a text-only button with
 * an arrow, never an underlined link, with the height of a text-only button (28 with a mouse, 32 with touch) and the
 * radius of a control (0,55 rem).
 */
const RESULT_SCREEN = "resultado mês incompleto e gráfico de vendas";

const CONTEXTS = [
  { name: "1280 com mouse", textHeight: 28, touch: false, width: "1280" },
  { name: "360 com toque", textHeight: 32, touch: true, width: "360" },
] as const;

const CONTROL_RADIUS_PX = 8.8;

const openScreen = async (page: Page, name: string) => {
  const screen = SCREENS.find((candidate) => candidate.name === name);
  expect(screen, `a tela "${name}" não está em SCREENS`).toBeDefined();
  await screen?.open(page, page.context());
};

const styleOf = (locator: Locator) =>
  locator.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      height: element.getBoundingClientRect().height,
      radius: Number.parseFloat(style.borderTopLeftRadius),
      underline: style.textDecorationLine,
    };
  });

test.beforeEach(({ browserName }, testInfo) => {
  test.skip(
    browserName !== "chromium" || testInfo.project.name !== "chromium-desktop",
    "the matrix sets its own viewports and pointer"
  );
});

for (const context of CONTEXTS) {
  test.describe(`mesmo botão · ${context.name}`, () => {
    test.use({
      hasTouch: context.touch,
      isMobile: context.touch,
      viewport: VIEWPORTS[context.width],
    });

    test('"Ver o que falta" é botão só texto, sem sublinhado, e mantém aria-expanded', async ({
      page,
    }) => {
      await openScreen(page, RESULT_SCREEN);
      const button = page.getByRole("button", {
        exact: true,
        name: "Ver o que falta",
      });
      await expect(button).toHaveAttribute("aria-expanded", "false");
      const style = await styleOf(button);
      expect(style.underline).toBe("none");
      expect(style.height).toBeCloseTo(context.textHeight, 0);
      expect(style.radius).toBeCloseTo(CONTROL_RADIUS_PX, 1);
      await button.click();
      await expect(button).toHaveAttribute("aria-expanded", "true");
    });
  });
}

const WRAP_CONTEXTS = [
  { name: "320 com toque", touch: true, width: "320", wraps: true },
  { name: "360 com toque", touch: true, width: "360", wraps: true },
  { name: "760 com mouse", touch: false, width: "760", wraps: false },
  { name: "1280 com mouse", touch: false, width: "1280", wraps: false },
] as const;

// 11 px of button padding and border plus the no-break space that ends the phrase
const LABEL_GAP_BESIDE_PX = 14;
const EDGE_TOLERANCE_PX = 1;

const warningGeometry = (page: Page) =>
  page.evaluate(() => {
    const summary = document.querySelector(
      '[aria-label="Qualidade dos dados"] p > span'
    );
    const button = [...document.querySelectorAll("button")].find(
      (candidate) => candidate.textContent?.trim() === "Ver o que falta"
    );
    const textRange = (element: Element | null | undefined) => {
      const range = document.createRange();
      const node = element?.firstChild;
      if (!node) {
        throw new Error("texto do aviso não encontrado");
      }
      range.selectNodeContents(node);
      return range.getBoundingClientRect();
    };
    const phrase = textRange(summary);
    const label = textRange(button);
    return {
      labelLeft: label.left,
      labelTop: label.top,
      phraseBottom: phrase.bottom,
      phraseLeft: phrase.left,
      phraseRight: phrase.right,
    };
  });

for (const context of WRAP_CONTEXTS) {
  test.describe(`recuo do botão do aviso · ${context.name}`, () => {
    test.use({
      hasTouch: context.touch,
      isMobile: context.touch,
      viewport: VIEWPORTS[context.width],
    });

    test(
      context.wraps
        ? '"Ver o que falta" na linha de baixo começa na borda da frase'
        : '"Ver o que falta" ao lado da frase mantém o vão',
      async ({ page }) => {
        await openScreen(page, RESULT_SCREEN);
        await expect(
          page.getByRole("button", { exact: true, name: "Ver o que falta" })
        ).toBeVisible();
        const geometry = await warningGeometry(page);
        if (context.wraps) {
          expect(geometry.labelTop).toBeGreaterThanOrEqual(
            geometry.phraseBottom - EDGE_TOLERANCE_PX
          );
          expect(
            Math.abs(geometry.labelLeft - geometry.phraseLeft)
          ).toBeLessThanOrEqual(EDGE_TOLERANCE_PX);
        } else {
          expect(geometry.labelTop).toBeLessThan(geometry.phraseBottom);
          expect(
            Math.abs(
              geometry.labelLeft - geometry.phraseRight - LABEL_GAP_BESIDE_PX
            )
          ).toBeLessThanOrEqual(EDGE_TOLERANCE_PX);
        }
      }
    );
  });
}

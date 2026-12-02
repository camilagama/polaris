/// <reference lib="dom" />
import { expect, type Locator, type Page, test } from "@playwright/test";
import { SCREENS, VIEWPORTS } from "../ui-screens";
import { openScreen } from "./matrix";
import { touchAreas } from "./measures";

/**
 * The controls of the settings screen of the public catalog that sit one under the other when the row breaks: the (i)
 * of "Produtos" over "Mostrar todos" and "Tirar todos", and "Abrir o catálogo" over "Copiar". Their 44 px areas are
 * measured one by one, at every width of the design, so that a gap that shrinks again fails here by name and not only
 * as a line of the general touch check of the screen.
 */
const SCREEN = "catálogo público no ar";
const WIDTHS = ["320", "360", "1280"] as const;
const TOUCH_MINIMUM = 44;
const OPEN_LINK = /^Abrir o catálogo/;
const PAIRS = [
  ["Sobre Produtos", "Mostrar todos"],
  ["Sobre Produtos", "Tirar todos"],
  ["Mostrar todos", "Tirar todos"],
  ["Abrir o catálogo", "Copiar"],
] as const;

const screen = SCREENS.find((candidate) => candidate.name === SCREEN);
if (!screen) {
  throw new Error(`ui-screens.ts must list "${SCREEN}"`);
}

function controls(page: Page): Record<string, Locator> {
  return {
    "Abrir o catálogo": page.getByRole("link", { name: OPEN_LINK }),
    Copiar: page.getByRole("button", { exact: true, name: "Copiar" }),
    "Mostrar todos": page.getByRole("button", { name: "Mostrar todos" }),
    "Sobre Produtos": page.getByRole("button", { name: "Sobre Produtos" }),
    "Tirar todos": page.getByRole("button", { name: "Tirar todos" }),
  };
}

for (const width of WIDTHS) {
  test.describe(`${SCREEN} · ${width} px · com toque`, () => {
    test.use({
      colorScheme: "light",
      hasTouch: true,
      isMobile: VIEWPORTS[width].width < 760,
      viewport: VIEWPORTS[width],
    });

    test("as áreas de toque de 44 px dos controles vizinhos não se sobrepõem", async ({
      page,
    }) => {
      await openScreen(screen, page);
      expect(
        await page.evaluate(() => matchMedia("(pointer: coarse)").matches),
        "o contexto tem toque"
      ).toBe(true);
      const found = controls(page);
      const names = Object.keys(found);
      await Promise.all(
        names.map(async (name) => {
          const control = found[name] as Locator;
          await expect(control, name).toBeVisible();
          await control.evaluate(
            (element, key) => element.setAttribute("data-touch-probe", key),
            name
          );
        })
      );
      const areas = await touchAreas(
        page,
        names.map((name) => `[data-touch-probe="${name}"]`)
      );
      const areaOf = (name: string) => {
        const area = areas[names.indexOf(name)];
        if (!area) {
          throw new Error(`sem área de toque para ${name}`);
        }
        return area;
      };
      for (const name of names) {
        const area = areaOf(name);
        expect
          .soft(area.right - area.left, `${name}: largura da área`)
          .toBeGreaterThanOrEqual(TOUCH_MINIMUM - 0.5);
        expect
          .soft(area.bottom - area.top, `${name}: altura da área`)
          .toBeGreaterThanOrEqual(TOUCH_MINIMUM - 0.5);
      }
      for (const [first, second] of PAIRS) {
        const one = areaOf(first);
        const other = areaOf(second);
        const across =
          Math.min(one.right, other.right) - Math.max(one.left, other.left);
        const down =
          Math.min(one.bottom, other.bottom) - Math.max(one.top, other.top);
        expect
          .soft(
            across > 1 && down > 1,
            `${first} e ${second} se sobrepõem em ${Math.round(across)} × ${Math.round(down)} px`
          )
          .toBe(false);
      }
    });
  });
}

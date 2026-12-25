/// <reference lib="dom" />
import { expect, type Page, test } from "@playwright/test";
import { catalogStates, openLiveCatalog } from "../ui-lot2-states";
import { VIEWPORTS } from "../ui-screens";
import { configureMatrix } from "./matrix";
import { touchAreas } from "./measures";

/**
 * "Compartilhar" beside "Copiar" on the live catalog: the 44 px areas of the two and of the link above them do not
 * overlap when the row breaks, nothing is cut or scrolls sideways, and a browser without `navigator.share` draws the
 * row it drew without the button.
 */
const WIDTHS = ["320", "360", "1280"] as const;
const TOUCH_MINIMUM = 44;
const OPEN_LINK = /^Abrir o catálogo/;
const COPY_NAME = /^(Copiar|Copiado)$/;
const SHARE_NAME = "Compartilhar o endereço do catálogo";
const PROBES = ["link", "copy", "share"] as const;
const PAIRS = [
  ["link", "copy"],
  ["link", "share"],
  ["copy", "share"],
] as const;

const copyButton = (page: Page) =>
  page.getByRole("button", { exact: true, name: COPY_NAME });

/** Marks the three controls of the address and reads their touch areas, each at least 44 px and none over another. */
async function expectAreasApart(page: Page) {
  const controls = {
    copy: copyButton(page),
    link: page.getByRole("link", { name: OPEN_LINK }),
    share: page.getByRole("button", { name: SHARE_NAME }),
  };
  for (const name of PROBES) {
    // biome-ignore lint/performance/noAwaitInLoops: one control at a time, in the same page
    await expect(controls[name], name).toBeVisible();
    await controls[name].evaluate(
      (element, key) => element.setAttribute("data-share-probe", key),
      name
    );
  }
  const areas = await touchAreas(
    page,
    PROBES.map((name) => `[data-share-probe="${name}"]`)
  );
  const areaOf = (name: (typeof PROBES)[number]) => {
    const area = areas[PROBES.indexOf(name)];
    if (!area) {
      throw new Error(`sem área de toque para ${name}`);
    }
    return area;
  };
  for (const name of PROBES) {
    const area = areaOf(name);
    expect(area.right - area.left, `${name}: largura`).toBeGreaterThanOrEqual(
      TOUCH_MINIMUM - 0.5
    );
    expect(area.bottom - area.top, `${name}: altura`).toBeGreaterThanOrEqual(
      TOUCH_MINIMUM - 0.5
    );
  }
  for (const [first, second] of PAIRS) {
    const one = areaOf(first);
    const other = areaOf(second);
    const across =
      Math.min(one.right, other.right) - Math.max(one.left, other.left);
    const down =
      Math.min(one.bottom, other.bottom) - Math.max(one.top, other.top);
    expect(
      across > 1 && down > 1,
      `${first} e ${second} se sobrepõem em ${Math.round(across)} × ${Math.round(down)} px`
    ).toBe(false);
  }
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth
    ),
    "sem rolagem lateral"
  ).toBeLessThanOrEqual(0);
}

configureMatrix();

for (const width of WIDTHS) {
  test.describe(`catálogo com compartilhar · ${width} px`, () => {
    test.use({
      colorScheme: "light",
      hasTouch: true,
      isMobile: VIEWPORTS[width].width < 760,
      viewport: VIEWPORTS[width],
    });

    test("Copiar e Compartilhar ficam lado a lado, com as áreas de toque separadas", async ({
      page,
    }) => {
      await catalogStates.live(page);
      await expectAreasApart(page);
      const copy = await copyButton(page).boundingBox();
      const share = await page
        .getByRole("button", { name: SHARE_NAME })
        .boundingBox();
      expect(share?.y).toBe(copy?.y);
      expect(share?.x).toBeGreaterThan(copy?.x ?? Number.POSITIVE_INFINITY);
    });
  });
}

test.describe("catálogo com compartilhar · 320 px com a letra em dobro", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: VIEWPORTS["320"] });

  test("os dois botões quebram de linha sem sobrepor as áreas de toque", async ({
    page,
  }) => {
    await catalogStates.live(page);
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "32px";
    });
    const share = page.getByRole("button", { name: SHARE_NAME });
    await expect
      .poll(async () => {
        const copy = await copyButton(page).boundingBox();
        const box = await share.boundingBox();
        return (box?.y ?? 0) - (copy?.y ?? 0);
      }, "Compartilhar desce para a linha de baixo")
      .toBeGreaterThan(0);
    await expectAreasApart(page);
  });
});

test.describe("catálogo sem compartilhar", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: VIEWPORTS["360"] });

  test("a fileira do endereço é o link e Copiar, sem botão desligado", async ({
    page,
  }) => {
    await openLiveCatalog(page);
    expect(await page.evaluate(() => "share" in navigator)).toBe(false);
    await expect(copyButton(page)).toBeVisible();
    await expect(page.getByRole("button", { name: SHARE_NAME })).toHaveCount(0);
    expect(
      await copyButton(page).evaluate((button) =>
        Array.from(button.parentElement?.children ?? [], (el) => el.tagName)
      )
    ).toEqual(["P", "BUTTON"]);
  });
});

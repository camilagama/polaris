/// <reference lib="dom" />

import type { Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { serveLabWorker } from "./worker-mark";

/**
 * The open option of a segmented strip in the dark, where its fill (`--secondary`) is the color of the strip
 * (`--muted`): exactly one 1 px `--input` outline is drawn in the strip, by the sliding pill at the full level of motion
 * and by the option itself without it, and it goes where the selection goes. In the light nothing is outlined, and the
 * boxes are the same in both themes.
 */

const DARK = /\bdark\b/;

/** Every border of a visible color inside the strip, the strip included, with the boxes of the strip and its options. */
function read(strip: Locator, option: string) {
  return strip.evaluate((element, selector) => {
    const box = (node: Element) => {
      const { height, width, x, y } = node.getBoundingClientRect();
      return { height, width, x, y };
    };
    const transparent = (color: string) =>
      color === "transparent" ||
      color.endsWith("/ 0)") ||
      (color.startsWith("rgba(") && color.endsWith(", 0)"));
    const outlines = [element, ...element.querySelectorAll("*")].flatMap(
      (node) => {
        const style = getComputedStyle(node);
        const sides = ["Top", "Right", "Bottom", "Left"] as const;
        const drawn = sides.filter(
          (side) =>
            style[`border${side}Style`] !== "none" &&
            style[`border${side}Width`] !== "0px" &&
            !transparent(style[`border${side}Color`])
        );
        if (style.display === "none" || drawn.length === 0) {
          return [];
        }
        return [
          {
            box: box(node),
            color: style.borderTopColor,
            sides: drawn.length,
            slot: node.getAttribute("data-slot"),
            width: style.borderTopWidth,
          },
        ];
      }
    );
    return {
      options: [...element.querySelectorAll(selector)].map(box),
      outlines,
      strip: box(element),
    };
  }, option);
}

/** The computed value of `--input`, as a border that uses it reads. */
const inputColor = (page: Page) =>
  page.evaluate(() => {
    const probe = document.createElement("i");
    probe.style.color = "var(--input)";
    document.body.append(probe);
    const { color } = getComputedStyle(probe);
    probe.remove();
    return color;
  });

type Box = Awaited<ReturnType<typeof read>>["strip"];

const off = (a: Box, b: Box) =>
  Math.max(
    Math.abs(a.x - b.x),
    Math.abs(a.y - b.y),
    Math.abs(a.width - b.width),
    Math.abs(a.height - b.height)
  );

/** Waits for the one outline to sit on the option at `index` (the pill takes 220 ms to get there). */
async function expectOneOutline(
  strip: Locator,
  option: string,
  index: number,
  drawer: string
) {
  const color = await inputColor(strip.page());
  await expect
    .poll(async () => {
      const { options, outlines } = await read(strip, option);
      const [outline] = outlines;
      return {
        color: outline?.color,
        count: outlines.length,
        onTheOption: outline
          ? off(outline.box, options[index] as Box) <= 0.5
          : false,
        sides: outline?.sides,
        slot: outline?.slot,
        width: outline?.width,
      };
    })
    .toEqual({
      color,
      count: 1,
      onTheOption: true,
      sides: 4,
      slot: drawer,
      width: "1px",
    });
}

async function openProducts(page: Page) {
  await page.addInitScript(() => {
    window.localStorage.setItem("polaris-tema", "escuro");
  });
  await serveLabWorker(page);
  await page.goto("/offline-screens-lab?screen=products&catalog=seeded");
  await page.getByLabel("Usuário").fill(`user-${crypto.randomUUID()}`);
  await page.getByRole("button", { exact: true, name: "Iniciar" }).click();
  await expect(page.getByTestId("message")).toContainText(
    "Iniciar: ok (ready)",
    { timeout: 20_000 }
  );
  await expect(page.getByText("Calça jeans")).toBeVisible();
  await expect(page.locator("html")).toHaveClass(DARK);
}

for (const reducedMotion of ["no-preference", "reduce"] as const) {
  test(`no escuro, a opção escolhida da faixa tem um só contorno, que acompanha a troca (movimento: ${reducedMotion})`, async ({
    page,
  }, testInfo) => {
    await page.emulateMedia({ reducedMotion });
    await openProducts(page);
    const strip = page.getByRole("tablist", { name: "Estado dos produtos" });
    // said by the project, not read from the page: only the desktop with no preference has the sliding pill
    const phone = testInfo.project.name.includes("mobile");
    let motion = phone ? "essential" : "full";
    if (reducedMotion === "reduce") {
      motion = "none";
    }
    await expect(page.locator("html")).toHaveAttribute("data-motion", motion);
    const drawer = motion === "full" ? "tabs-indicator" : "tabs-trigger";
    const option = '[role="tab"]';

    await expectOneOutline(strip, option, 0, drawer);
    await strip.getByRole("tab", { name: "Arquivados" }).click();
    await expectOneOutline(strip, option, 1, drawer);
    await strip.getByRole("tab", { name: "Ativos" }).click();
    await expectOneOutline(strip, option, 0, drawer);
    // the pill lies under the options: an open option with its own fill would cover the outline
    if (drawer === "tabs-indicator") {
      await expect(strip.getByRole("tab", { name: "Ativos" })).toHaveCSS(
        "background-color",
        "rgba(0, 0, 0, 0)"
      );
    }

    const dark = await read(strip, option);
    await page.locator("html").evaluate((root) => {
      root.classList.remove("dark");
    });
    // with reduced motion every property still transitions for 0.01 ms: a first read may give the dark value
    await expect
      .poll(async () => (await read(strip, option)).outlines)
      .toEqual([]);
    const light = await read(strip, option);
    expect(off(light.strip, dark.strip)).toBeLessThanOrEqual(0.5);
    expect(light.options).toHaveLength(2);
    for (const [index, box] of light.options.entries()) {
      expect(off(box, dark.options[index] as Box)).toBeLessThanOrEqual(0.5);
    }
  });
}

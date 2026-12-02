/// <reference lib="dom" />
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { watchCspViolations } from "../e2e/csp-fixture";
import {
  expectNoTypedDates,
  footerRuleAlpha,
  panelHeight,
  touchDay,
} from "../e2e/date-pickers";
import { expectMotionLevel } from "./motion-expect";
import { axeFaults } from "./ui-guardrails/measures";

/**
 * The date pickers of src/ui/ in the gallery: the calendar chunk loads on demand; one date is chosen with a
 * touch, with "Hoje" and with the arrows; a disabled day is aria-disabled, says why and is not chosen; the period
 * keeps the popover open on the first touch and closes on the second, the shortcuts and "Limpar" work, and an
 * inverted range cannot be made. At 360 and 1280 px: the size of the days (36 px with a mouse, 44 with touch), one
 * month or two, nothing past the window, the focus of 3 px. The popover moves as Base UI's does, and the page that
 * asks for no motion stops it. axe finds nothing with each picker open, in both themes. "Hoje" is `24/10/2026` in the
 * gallery.
 */
// with or without the query of a second try (`?retry=1`)
const CALENDAR_CHUNK = /\/assets\/calendar-[\w-]+\.js(\?.*)?$/;
const CALENDAR_CHUNK_URL = /\/assets\/calendar-[\w-]+\.js$/;
const VIEWPORTS = [
  { height: 740, width: 360 },
  { height: 800, width: 1280 },
] as const;

async function openGallery(page: Page, theme: string | null = null) {
  if (theme) {
    await page.addInitScript((stored) => {
      window.localStorage.setItem("polaris-tema", stored);
    }, theme);
  }
  await page.goto("/ui-galeria");
  await expect(
    page.getByRole("heading", { name: "Galeria da interface" })
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Calendário" }).getByRole("grid")
  ).toBeVisible();
}

const day = (scope: Locator | Page, iso: string) =>
  scope.locator(`button[data-day="${iso}"]`);

/**
 * The button of a picker: its accessible name starts with the label and a comma. Anchored at the start because a day
 * of a period also says "período," in its name.
 */
const trigger = (page: Page, name: string) =>
  page.getByRole("button", {
    name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`),
  });

async function openPicker(page: Page, name: string, label: string) {
  await trigger(page, name).click();
  const popup = page.getByRole("dialog", { name: label });
  await expect(popup.getByRole("grid").first()).toBeVisible();
  return popup;
}

async function expectDisabledDay(off: Locator) {
  await expect(off).toHaveAttribute("aria-disabled", "true");
  await expect(off).not.toHaveAttribute("disabled");
  await expect(off).toHaveAccessibleDescription("Só até hoje");
}

/**
 * Waits until the button has the same place for several frames in a row (the popover has finished its entrance and
 * its placement). A mouse held at a point computed earlier lands outside a popover that moves or flips to the other
 * side of the field, and that is an outside press that closes it.
 */
async function expectStill(button: Locator) {
  const place = () =>
    button.evaluate(
      (element) =>
        new Promise<string>((resolve) => {
          const read = () => {
            const box = element.getBoundingClientRect();
            return `${box.x},${box.y},${scrollY}`;
          };
          const before = read();
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              resolve(before === read() ? before : "moving");
            });
          });
        })
    );
  let previous = "";
  let still = 0;
  await expect
    .poll(
      async () => {
        const now = await place();
        still = now === previous && now !== "moving" ? still + 1 : 0;
        previous = now;
        return still >= 5;
      },
      { intervals: [50], timeout: 10_000 }
    )
    .toBe(true);
}

/** The reason of the turned-off days, as the text under the month (hidden, with its height kept, until one has the focus). */
const reasonLine = (popup: Locator) =>
  popup.getByText("Só até hoje", { exact: true });

async function pickShortcut(page: Page, name: string) {
  const popup = await openPicker(page, "Período,", "Período");
  await popup
    .getByRole("group", { name: "Atalhos do período" })
    .getByRole("button", { exact: true, name })
    .click();
  await expect(popup).toBeHidden();
}

/**
 * axe over one open picker, then closed with Escape. Over the popover only: on a phone it opens over the next field
 * of the gallery, and a target covered by an open popover is not a fault of either (the page with every picker
 * closed is checked whole).
 */
async function axeWithOpen(page: Page, label: string, offDay?: string) {
  const popup = await openPicker(page, `${label},`, label);
  if (offDay) {
    await day(popup, "2026-10-24").focus();
    await page.keyboard.press("ArrowRight");
    await expect(day(popup, offDay)).toBeFocused();
    await expect(day(popup, offDay)).toHaveAttribute("aria-disabled", "true");
  }
  const faults = await axeFaults(page, '[data-slot="popover-content"]');
  await page.keyboard.press("Escape");
  await expect(popup).toBeHidden();
  return faults;
}

/** What a day looks like to the pointer: the fill, the cursor, the opacity of the button and its press scale. */
const paint = (button: Locator) =>
  button.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      background: style.backgroundColor,
      cursor: style.cursor,
      opacity: style.opacity,
      transform: style.transform,
    };
  });

/** Whether the page is in the touch sizes (the `touch` variant of theme.css). */
const isTouch = (page: Page) =>
  page.evaluate(
    () =>
      window.matchMedia("(pointer: coarse), not all and (min-width: 47.5rem)")
        .matches
  );

test("o calendário vem do seu próprio chunk, baixado quando a galeria pede um", async ({
  page,
}) => {
  const csp = await watchCspViolations(page);
  const requested: string[] = [];
  page.on("request", (request) => {
    if (CALENDAR_CHUNK_URL.test(request.url())) {
      requested.push(request.url());
    }
  });
  await openGallery(page);
  expect(requested).toHaveLength(1);
  expect(csp.violations()).toEqual([]);
});

const FAILED_TEXT = "O calendário não abriu.";
const OFFLINE_TEXT = "Sem conexão. O calendário abre quando a conexão voltar.";

/** The box of the calendar inside the section of the gallery that shows the month alone. */
const inlineBox = (page: Page) =>
  page.getByRole("region", { name: "Calendário" }).getByRole("alert");

test("sem o chunk do calendário, com rede: o seletor abre, diz que o calendário não abriu e oferece Tentar novamente; Hoje continua no rodapé", async ({
  page,
}) => {
  await page.route(CALENDAR_CHUNK, (route) => route.abort());
  await page.goto("/ui-galeria");
  await expect(inlineBox(page)).toHaveText(`${FAILED_TEXT}Tentar novamente`);
  await trigger(page, "Data da despesa,").click();
  const popup = page.getByRole("dialog", { name: "Data da despesa" });
  await expect(popup.getByRole("alert")).toContainText(FAILED_TEXT);
  await expect(
    popup.getByRole("button", { name: "Tentar novamente" })
  ).toBeVisible();
  await expect(popup.getByRole("button", { name: "Hoje" })).toBeVisible();
});

test("sem o chunk do calendário e sem internet: diz Sem conexão, sem botão, Hoje continua e o calendário abre sozinho quando a conexão volta", async ({
  page,
}) => {
  await page.addInitScript(() => {
    (window as unknown as { offlineNow: boolean }).offlineNow = true;
    Object.defineProperty(navigator, "onLine", {
      configurable: true,
      get: () => !(window as unknown as { offlineNow: boolean }).offlineNow,
    });
  });
  const connection: { blocked: boolean } = { blocked: true };
  await page.route(CALENDAR_CHUNK, (route) =>
    connection.blocked ? route.abort("internetdisconnected") : route.fallback()
  );
  await page.goto("/ui-galeria");
  await expect(inlineBox(page)).toHaveText(OFFLINE_TEXT);
  await expect(
    inlineBox(page).getByRole("button", { name: "Tentar novamente" })
  ).toHaveCount(0);
  await trigger(page, "Data da despesa,").click();
  const popup = page.getByRole("dialog", { name: "Data da despesa" });
  await expect(popup.getByRole("alert")).toHaveText(OFFLINE_TEXT);
  await expect(popup.getByRole("button", { name: "Hoje" })).toBeVisible();
  await page.keyboard.press("Escape");

  // the connection is back: the event makes the calendar ask again, with no click
  connection.blocked = false;
  await page.evaluate(() => {
    (window as unknown as { offlineNow: boolean }).offlineNow = false;
    window.dispatchEvent(new Event("online"));
  });
  await expect(
    page.getByRole("region", { name: "Calendário" }).getByRole("grid")
  ).toBeVisible();
});

test("Tentar novamente refaz o pedido do chunk sem recarregar a página e o calendário abre", async ({
  page,
}) => {
  let asked = 0;
  await page.route(CALENDAR_CHUNK, (route) => {
    asked += 1;
    return asked === 1 ? route.abort("failed") : route.fallback();
  });
  await page.goto("/ui-galeria");
  await expect(inlineBox(page)).toContainText(FAILED_TEXT);
  await page.evaluate(() => {
    (window as unknown as { stillHere: boolean }).stillHere = true;
  });
  await inlineBox(page)
    .getByRole("button", { name: "Tentar novamente" })
    .click();
  await expect(
    page.getByRole("region", { name: "Calendário" }).getByRole("grid")
  ).toBeVisible();
  expect(asked).toBe(2);
  // the same page: nothing reloaded
  expect(
    await page.evaluate(
      () => (window as unknown as { stillHere?: boolean }).stillHere
    )
  ).toBe(true);
});

/**
 * Safari: the failed `import()` does not name the chunk, so there is no second try by path. The chunk answers with a
 * module that throws Safari's own message, which Chromium hands to the page as the reason of the rejection.
 */
const SAFARI_MESSAGE = "Importing a module script failed.";
const RELOAD_TEXT = "Recarregar a página";
const RELOAD_OFFLINE_TEXT =
  "Sem conexão. Conecte-se e recarregue a página para abrir o calendário.";

async function chunkFailsLikeSafari(page: Page, count: { asked: number }) {
  await page.route(CALENDAR_CHUNK, (route) => {
    count.asked += 1;
    return route.fulfill({
      body: `throw new Error(${JSON.stringify(SAFARI_MESSAGE)});`,
      contentType: "text/javascript",
    });
  });
}

test("Safari com rede: o botão é Recarregar a página, nada recarrega sozinho e o clique recarrega", async ({
  page,
}) => {
  const count = { asked: 0 };
  await page.clock.install();
  await chunkFailsLikeSafari(page, count);
  await page.goto("/ui-galeria");
  await expect(inlineBox(page)).toHaveText(`${FAILED_TEXT}${RELOAD_TEXT}`);
  await expect(
    inlineBox(page).getByRole("button", { name: "Tentar novamente" })
  ).toHaveCount(0);
  await page.evaluate(() => {
    (window as unknown as { stillHere: boolean }).stillHere = true;
  });
  // a while with the box open: the page's clock runs on and the page is not reloaded by itself
  await page.clock.runFor(500);
  await page.evaluate(() => 0);
  expect(
    await page.evaluate(
      () => (window as unknown as { stillHere?: boolean }).stillHere
    )
  ).toBe(true);
  expect(count.asked).toBe(1);
  const reloaded = page.waitForEvent("load");
  await inlineBox(page).getByRole("button", { name: RELOAD_TEXT }).click();
  await reloaded;
  // a new page load: what the old page kept in memory is gone
  expect(
    await page.evaluate(
      () => (window as unknown as { stillHere?: boolean }).stillHere
    )
  ).toBeUndefined();
});

test("Safari sem internet: manda conectar e recarregar, sem botão; com a conexão de volta aparece Recarregar a página, sem recarregar", async ({
  page,
}) => {
  await page.addInitScript(() => {
    (window as unknown as { offlineNow: boolean }).offlineNow = true;
    Object.defineProperty(navigator, "onLine", {
      configurable: true,
      get: () => !(window as unknown as { offlineNow: boolean }).offlineNow,
    });
  });
  const count = { asked: 0 };
  await chunkFailsLikeSafari(page, count);
  await page.goto("/ui-galeria");
  await expect(inlineBox(page)).toHaveText(RELOAD_OFFLINE_TEXT);
  await expect(inlineBox(page).getByRole("button")).toHaveCount(0);
  await page.evaluate(() => {
    (window as unknown as { stillHere: boolean }).stillHere = true;
  });

  await page.evaluate(() => {
    (window as unknown as { offlineNow: boolean }).offlineNow = false;
    window.dispatchEvent(new Event("online"));
  });
  await expect(inlineBox(page)).toHaveText(`${FAILED_TEXT}${RELOAD_TEXT}`);
  // the same page, the chunk not asked for again: only the person's click reloads
  expect(
    await page.evaluate(
      () => (window as unknown as { stillHere?: boolean }).stillHere
    )
  ).toBe(true);
  expect(count.asked).toBe(1);
});

test("enquanto o chunk não chega a caixa de espera é um status que diz Abrindo o calendário… e tem o tamanho do mês", async ({
  page,
}) => {
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(CALENDAR_CHUNK, async (route) => {
    await gate;
    await route.fallback();
  });
  await page.goto("/ui-galeria");
  const waiting = page
    .getByRole("region", { name: "Calendário" })
    .getByRole("status")
    .filter({ hasText: "Abrindo o calendário…" });
  await expect(waiting).toBeVisible();
  const before = await waiting.boundingBox();
  release();
  const grid = page
    .getByRole("region", { name: "Calendário" })
    .getByRole("grid");
  await expect(grid).toBeVisible();
  await expect(waiting).toHaveCount(0);
  // the box was the size of the month: the grid that came in its place has the same width and height
  const calendar = page
    .getByRole("region", { name: "Calendário" })
    .locator('[data-slot="calendar"]');
  const after = await calendar.boundingBox();
  // the gallery's month has a reason for its disabled days: its line, hidden but with its height, is under the month
  const line = await calendar
    .locator("xpath=following-sibling::p")
    .boundingBox();
  expect(before).not.toBeNull();
  expect(after).not.toBeNull();
  expect(line).not.toBeNull();
  expect(Math.abs((after?.width ?? 0) - (before?.width ?? 0))).toBeLessThan(
    1.5
  );
  expect(
    Math.abs((after?.height ?? 0) + (line?.height ?? 0) - (before?.height ?? 0))
  ).toBeLessThan(1.5);
});

for (const viewport of VIEWPORTS) {
  test.describe(`a ${viewport.width} px`, () => {
    test.use({ viewport });

    test("data única: o toque escolhe e fecha, Hoje escolhe hoje, o botão diz o rótulo e a data", async ({
      page,
    }) => {
      await openGallery(page);
      const button = trigger(page, "Data da despesa,");
      await expect(button).toHaveAccessibleName(
        "Data da despesa, Escolher data"
      );
      await expect(button).toHaveText("Escolher data");

      let popup = await openPicker(page, "Data da despesa,", "Data da despesa");
      await expect(popup.getByText("Outubro de 2026")).toBeVisible();
      await expect(
        popup.getByRole("button", { name: "Mês anterior" })
      ).toBeVisible();
      await expect(
        popup.getByRole("button", { name: "Próximo mês" })
      ).toBeVisible();
      await day(popup, "2026-10-15").click();
      await expect(popup).toBeHidden();
      await expect(button).toHaveAccessibleName("Data da despesa, 15/10/2026");
      await expect(button).toHaveText("15/10/2026");

      popup = await openPicker(page, "Data da despesa,", "Data da despesa");
      await expect(day(popup, "2026-10-15")).toHaveAttribute(
        "data-selected-single",
        "true"
      );
      await popup.getByRole("button", { exact: true, name: "Hoje" }).click();
      await expect(popup).toBeHidden();
      await expect(button).toHaveText("24/10/2026");
    });

    test("data única pelo teclado: o foco vai ao dia escolhido, as setas andam e Enter escolhe", async ({
      page,
    }) => {
      await openGallery(page);
      await trigger(page, "Data de competência,").focus();
      await page.keyboard.press("Enter");
      const popup = page.getByRole("dialog", { name: "Data de competência" });
      await expect(day(popup, "2026-10-24")).toBeFocused();
      await page.keyboard.press("ArrowRight");
      await expect(day(popup, "2026-10-25")).toBeFocused();
      await page.keyboard.press("ArrowDown");
      await expect(day(popup, "2026-11-01")).toBeFocused();
      await expect(popup.getByText("Novembro de 2026")).toBeVisible();
      // the focus of the day is the 3 px outline of every control
      const outline = await day(popup, "2026-11-01").evaluate((element) => {
        const style = getComputedStyle(element);
        return { style: style.outlineStyle, width: style.outlineWidth };
      });
      expect(outline).toEqual({ style: "solid", width: "3px" });
      await page.keyboard.press("Enter");
      await expect(popup).toBeHidden();
      await expect(trigger(page, "Data de competência,")).toHaveAccessibleName(
        "Data de competência, 01/11/2026"
      );
      // closing gives the focus back to the button
      await expect(trigger(page, "Data de competência,")).toBeFocused();
    });

    test("dia fora do permitido: aria-disabled, diz o motivo e não é escolhido", async ({
      page,
    }) => {
      await openGallery(page);
      const popup = await openPicker(
        page,
        "Data do pagamento,",
        "Data do pagamento"
      );
      await expectDisabledDay(day(popup, "2026-10-04"));
      await expectDisabledDay(day(popup, "2026-10-25"));
      await expect(day(popup, "2026-10-10")).not.toHaveAttribute(
        "aria-disabled"
      );
      // the arrows reach the turned-off day and the reason shows as text while it has the focus; Enter and Space do not
      // choose it nor close the popup
      const reason = reasonLine(popup);
      await day(popup, "2026-10-24").focus();
      await expect(reason).toBeHidden();
      await page.keyboard.press("ArrowRight");
      await expect(day(popup, "2026-10-25")).toBeFocused();
      await expect(reason).toBeVisible();
      await page.keyboard.press("Enter");
      await page.keyboard.press("Space");
      await expect(popup).toBeVisible();
      await expect(day(popup, "2026-10-25")).toBeFocused();
      await expect(trigger(page, "Data do pagamento,")).toHaveText(
        "Escolher data"
      );
      await page.keyboard.press("ArrowLeft");
      await expect(day(popup, "2026-10-24")).toBeFocused();
      await expect(reason).toBeHidden();
      // the inline calendar of the gallery: the same reason after today
      const inline = page.getByRole("region", { name: "Calendário" });
      await expect(day(inline, "2026-10-30")).toHaveAccessibleDescription(
        "Só até hoje"
      );
    });

    test("data obrigatória: o erro é Escolha uma data, ligado ao botão", async ({
      page,
    }) => {
      await openGallery(page);
      const button = trigger(page, "Vencimento,");
      await expect(button).toHaveAttribute("aria-invalid", "true");
      await expect(button).toHaveAccessibleDescription("Escolha uma data");
      const popup = await openPicker(page, "Vencimento,", "Vencimento");
      await day(popup, "2026-10-20").click();
      await expect(button).not.toHaveAttribute("aria-invalid");
      await expect(page.getByText("Escolha uma data")).toHaveCount(0);
    });

    test("período: o 1º toque marca o início sem fechar, o 2º fecha; antes do início vira o início", async ({
      page,
    }) => {
      const csp = await watchCspViolations(page);
      await openGallery(page);
      const button = trigger(page, "Período das vendas,");
      await expect(button).toHaveText("Escolher período");
      const popup = await openPicker(
        page,
        "Período das vendas,",
        "Período das vendas"
      );
      await day(popup, "2026-10-10").click();
      await expect(popup).toBeVisible();
      await expect(
        popup.getByText("Início 10/10. Escolha o último dia.")
      ).toBeVisible();
      await expect(button).toHaveText("Escolher período");
      await day(popup, "2026-10-05").click();
      await expect(popup).toBeHidden();
      await expect(button).toHaveText("05/10 a 10/10");
      await expect(button).toHaveAccessibleName(
        "Período das vendas, 05/10 a 10/10"
      );

      // the same day twice is one day, written in full
      const again = await openPicker(
        page,
        "Período das vendas,",
        "Período das vendas"
      );
      await day(again, "2026-10-12").click();
      await day(again, "2026-10-12").click();
      await expect(again).toBeHidden();
      await expect(button).toHaveText("12/10/2026");

      // other months and a range across them: nothing the calendar draws needs a style the CSP refuses
      const across = await openPicker(
        page,
        "Período das vendas,",
        "Período das vendas"
      );
      await across.getByRole("button", { name: "Mês anterior" }).click();
      await expect(across.getByText("Setembro de 2026").first()).toBeVisible();
      await day(across, "2026-09-28").click();
      await across.getByRole("button", { name: "Próximo mês" }).click();
      await day(across, "2026-10-03").click();
      await expect(across).toBeHidden();
      await expect(button).toHaveText("28/09 a 03/10");
      expect(csp.violations()).toEqual([]);
    });

    test("período: os atalhos fecham com o intervalo e Limpar apaga", async ({
      page,
    }) => {
      await openGallery(page);
      const button = trigger(page, "Período,");
      await expect(button).toHaveText("01/10 a 24/10");
      let popup = await openPicker(page, "Período,", "Período");
      const shortcuts = popup.getByRole("group", {
        name: "Atalhos do período",
      });
      await expect(
        shortcuts.getByRole("button", { name: "Este mês" })
      ).toHaveAttribute("aria-pressed", "true");
      await shortcuts.getByRole("button", { name: "7 dias" }).click();
      await expect(popup).toBeHidden();
      await expect(button).toHaveText("18/10 a 24/10");

      await pickShortcut(page, "Mês passado");
      await expect(button).toHaveText("01/09 a 30/09");
      await pickShortcut(page, "Hoje");
      await expect(button).toHaveText("24/10/2026");
      await pickShortcut(page, "Este mês");
      await expect(button).toHaveText("01/10 a 24/10");

      popup = await openPicker(page, "Período,", "Período");
      await popup.getByRole("button", { name: "Limpar" }).click();
      await expect(popup).toBeHidden();
      await expect(button).toHaveText("Escolher período");
      await expect(button).toHaveAccessibleName("Período, Escolher período");
    });

    for (const [name, label, state] of [
      ["Período das vendas,", "Período das vendas", "sem período"],
      ["Período,", "Período", "com período"],
    ] as const) {
      test(`período ${state}: não há botão de digitar as datas nem campo de texto, e o painel mantém a altura e a largura ao marcar o 1º dia`, async ({
        page,
      }) => {
        await openGallery(page);
        const popup = await openPicker(page, name, label);
        await expectNoTypedDates(popup);
        await expectStill(popup.getByRole("grid").first());
        const before = await popup.boundingBox();
        const heightBefore = await panelHeight(popup);
        const clear = popup.locator("button", { hasText: "Limpar" });
        if (state === "sem período") {
          await expect(clear).toBeHidden();
          expect(await footerRuleAlpha(popup)).toBe(0);
        } else {
          expect(await footerRuleAlpha(popup)).toBeGreaterThan(0);
        }

        await day(popup, "2026-10-10").click();
        await expect(
          popup.getByText("Início 10/10. Escolha o último dia.")
        ).toBeVisible();
        await expectNoTypedDates(popup);
        const after = await popup.boundingBox();
        expect(after?.height).toBeCloseTo(before?.height ?? 0, 0);
        expect(after?.width).toBeCloseTo(before?.width ?? 0, 0);
        expect(await panelHeight(popup)).toBeCloseTo(heightBefore, 1);
        await expect(clear).toBeVisible();
        expect(await footerRuleAlpha(popup)).toBeGreaterThan(0);
      });
    }

    test("período só pelo teclado: PageUp leva ao mês de dois meses atrás, Enter marca o início e o fim, e os atalhos seguem por Tab", async ({
      page,
    }) => {
      await openGallery(page);
      await trigger(page, "Período das vendas,").focus();
      await page.keyboard.press("Enter");
      const popup = page.getByRole("dialog", { name: "Período das vendas" });
      await expect(day(popup, "2026-10-24")).toBeFocused();

      await page.keyboard.press("PageUp");
      await expect(day(popup, "2026-09-24")).toBeFocused();
      await page.keyboard.press("PageUp");
      await expect(day(popup, "2026-08-24")).toBeFocused();
      await expect(popup.getByText("Agosto de 2026").first()).toBeVisible();
      await page.keyboard.press("Enter");
      await expect(
        popup.getByText("Início 24/08. Escolha o último dia.")
      ).toBeVisible();
      await expect(popup).toBeVisible();
      await page.keyboard.press("ArrowDown");
      await expect(day(popup, "2026-08-31")).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(popup).toBeHidden();
      const button = trigger(page, "Período das vendas,");
      await expect(button).toHaveText("24/08 a 31/08");
      await expect(button).toBeFocused();

      await page.keyboard.press("Enter");
      const again = page.getByRole("dialog", { name: "Período das vendas" });
      await expect(day(again, "2026-08-24")).toBeFocused();
      await expect
        .poll(
          async () => {
            await page.keyboard.press("Shift+Tab");
            return await page.evaluate(
              () => (document.activeElement as HTMLElement).dataset.preset ?? ""
            );
          },
          { intervals: [50], timeout: 5000 }
        )
        .not.toBe("");
      await page.keyboard.press("Enter");
      await expect(again).toBeHidden();
    });

    test("período: um mês em qualquer largura, o dia com 36 px no mouse e 44 no toque, nada fora da janela", async ({
      page,
    }) => {
      await openGallery(page);
      const popup = await openPicker(page, "Período,", "Período");
      await expect(popup.getByRole("grid")).toHaveCount(1);
      const size = (await isTouch(page)) ? 44 : 36;
      const box = await day(popup, "2026-10-15").boundingBox();
      expect(box?.width).toBeCloseTo(size, 0);
      expect(box?.height).toBeCloseTo(size, 0);
      expect(
        await day(popup, "2026-10-15").evaluate(
          (element) => getComputedStyle(element, "::before").content
        )
      ).toBe("none");
      const popupBox = await popup.boundingBox();
      expect(popupBox?.x).toBeGreaterThanOrEqual(0);
      expect((popupBox?.x ?? 0) + (popupBox?.width ?? 0)).toBeLessThanOrEqual(
        viewport.width
      );
      const sideways = await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth
      );
      expect(sideways).toBeLessThanOrEqual(0);
    });

    for (const reducedMotion of ["no-preference", "reduce"] as const) {
      test(`o popover se move como o do Base UI no nível full e para no celular e com prefers-reduced-motion (${reducedMotion})`, async ({
        page,
      }) => {
        await page.emulateMedia({ reducedMotion });
        await openGallery(page);
        const popup = await openPicker(page, "Período,", "Período");
        const duration = await popup.evaluate(
          (element) => getComputedStyle(element).animationDuration
        );
        const seconds = Number.parseFloat(duration);
        // on a phone (the Pixel 5 project at 360 px, `essential`) the popover has no animation at all; with
        // prefers-reduced-motion it keeps only the fade of opacity, at any level
        const full = (await expectMotionLevel(page)) === "full";
        if (reducedMotion === "reduce") {
          expect(seconds).toBeCloseTo(0.14, 3);
        } else if (!full) {
          expect(seconds).toBeLessThan(0.001);
        } else {
          expect(seconds).toBeCloseTo(0.15, 3);
        }
        await page.keyboard.press("Escape");
        await expect(popup).toBeHidden();
      });
    }
  });
}

test.describe("reaberto no meio da saída, a 1280 px", () => {
  test.use({ viewport: { height: 800, width: 1280 } });

  /**
   * A choice that closes the popup, then a click on the button one turn of the page later (React has applied the
   * close by then). Resolves to whether the popup was still on screen, leaving, when the button was clicked: its exit
   * lasts 150 ms at the full motion level and is instant below it, where the test would prove nothing.
   */
  const chooseAndReopen = (page: Page, prefix: string, choice: string) =>
    page.evaluate(
      async ({ choiceName, labelPrefix }) => {
        const chosen = [
          ...document.querySelectorAll<HTMLElement>(
            '[data-slot="popover-content"] button'
          ),
        ].find((button) => button.textContent?.trim() === choiceName);
        chosen?.click();
        await new Promise<void>((resolve) => {
          setTimeout(resolve, 0);
        });
        const leaving =
          document.querySelector('[data-slot="popover-content"]') !== null;
        document
          .querySelector<HTMLElement>(`button[aria-label^="${labelPrefix}"]`)
          ?.click();
        return leaving;
      },
      { choiceName: choice, labelPrefix: prefix }
    );

  test("data única: o calendário reaberto durante a saída abre no mês da data, não no que ficou na tela", async ({
    page,
  }) => {
    await openGallery(page);
    const popup = await openPicker(page, "Data da despesa,", "Data da despesa");
    await popup.getByRole("button", { name: "Próximo mês" }).click();
    await expect(popup.getByText("Novembro de 2026")).toBeVisible();

    expect(await chooseAndReopen(page, "Data da despesa,", "Hoje")).toBe(true);
    await expect(trigger(page, "Data da despesa,")).toHaveText("24/10/2026");
    await expect(popup.getByText("Outubro de 2026")).toBeVisible();
    await expect(popup.getByText("Novembro de 2026")).toBeHidden();
  });

  test("período: o painel reaberto durante a saída abre no mês do período, não no que ficou na tela", async ({
    page,
  }) => {
    await openGallery(page);
    const popup = await openPicker(page, "Período,", "Período");
    await popup.getByRole("button", { name: "Próximo mês" }).click();
    await expect(popup.getByText("Novembro de 2026")).toBeVisible();

    expect(await chooseAndReopen(page, "Período,", "Hoje")).toBe(true);
    await expect(trigger(page, "Período,")).toHaveText("24/10/2026");
    await expect(popup.getByText("Outubro de 2026")).toBeVisible();
    await expect(popup.getByText("Novembro de 2026")).toBeHidden();
  });
});

test.describe("dia desligado, com o mouse a 1280 px", () => {
  test.use({
    hasTouch: false,
    isMobile: false,
    viewport: { height: 800, width: 1280 },
  });

  test("o clique foca o dia e mostra o motivo sem escolher; o mouse sobre ele não acende nem afunda; só o número apaga e o contorno do foco fica inteiro", async ({
    page,
  }) => {
    await openGallery(page);
    await trigger(page, "Data do pagamento,").evaluate((element) => {
      element.scrollIntoView({ block: "start" });
      window.scrollBy(0, -100);
    });
    const popup = await openPicker(
      page,
      "Data do pagamento,",
      "Data do pagamento"
    );
    const off = day(popup, "2026-10-25");
    const reason = reasonLine(popup);
    await expect(reason).toBeHidden();
    await expectStill(off);
    await off.hover();
    expect(await paint(off)).toEqual({
      background: "rgba(0, 0, 0, 0)",
      cursor: "not-allowed",
      opacity: "1",
      transform: "none",
    });
    await page.mouse.down();
    expect((await paint(off)).transform).toBe("none");
    await page.mouse.up();
    await expect(off).toBeFocused();
    await expect(reason).toBeVisible();
    await expect(popup).toBeVisible();
    await expect(trigger(page, "Data do pagamento,")).toHaveText(
      "Escolher data"
    );
    // a valid day does light up under the same mouse: the control of the check above
    const allowed = day(popup, "2026-10-23");
    await allowed.hover();
    await expect
      .poll(async () => (await paint(allowed)).background)
      .not.toBe("rgba(0, 0, 0, 0)");
    // the number is what fades; the 3 px outline of the focus is the one of every control, at full opacity
    await day(popup, "2026-10-24").focus();
    await page.keyboard.press("ArrowRight");
    await expect(off).toBeFocused();
    const outline = await off.evaluate((element) => {
      const style = getComputedStyle(element);
      return { style: style.outlineStyle, width: style.outlineWidth };
    });
    expect(outline).toEqual({ style: "solid", width: "3px" });
    expect(await paint(off)).toMatchObject({ opacity: "1" });
    await page.mouse.move(0, 0);
    await expect(reason).toBeVisible();
  });
});

test.describe("dia desligado, com toque a 360 px", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { height: 740, width: 360 },
  });

  test("o toque no dia foca, mostra o motivo e não escolhe nem fecha", async ({
    page,
  }) => {
    await openGallery(page);
    const popup = await openPicker(
      page,
      "Data do pagamento,",
      "Data do pagamento"
    );
    const reason = reasonLine(popup);
    await expect(reason).toBeHidden();
    // forced: Playwright counts an aria-disabled button as not enabled, but the touch itself lands on the day
    await day(popup, "2026-10-25").tap({ force: true });
    await expect(day(popup, "2026-10-25")).toBeFocused();
    await expect(reason).toBeVisible();
    await expect(popup).toBeVisible();
    await expect(trigger(page, "Data do pagamento,")).toHaveText(
      "Escolher data"
    );
    await day(popup, "2026-10-23").tap();
    await expect(popup).toBeHidden();
    await expect(trigger(page, "Data do pagamento,")).toHaveText("23/10/2026");
  });
});

test.describe("dia desligado, a 360 x 600 com toque", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { height: 600, width: 360 },
  });

  test("com pouca altura só o mês rola e a linha do motivo fica à vista, presa ao pé da caixa do mês", async ({
    page,
  }) => {
    await openGallery(page);
    const popup = await openPicker(
      page,
      "Data do pagamento,",
      "Data do pagamento"
    );
    await day(popup, "2026-10-24").focus();
    await page.keyboard.press("ArrowRight");
    await expect(day(popup, "2026-10-25")).toBeFocused();
    const reason = reasonLine(popup);
    await expect(reason).toBeVisible();
    const month = popup.locator("[data-date-month]");
    const line = await reason.boundingBox();
    const box = await month.boundingBox();
    expect(line).not.toBeNull();
    expect(box).not.toBeNull();
    expect(line?.y).toBeGreaterThanOrEqual(0);
    expect((line?.y ?? 0) + (line?.height ?? 0)).toBeLessThanOrEqual(600);
    expect((line?.y ?? 0) + (line?.height ?? 0)).toBeLessThanOrEqual(
      (box?.y ?? 0) + (box?.height ?? 0) + 1
    );
    await expect(
      popup.getByRole("button", { exact: true, name: "Hoje" })
    ).toBeInViewport();
  });
});

test.describe("dia desligado, a 360 x 420 com toque", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { height: 420, width: 360 },
  });

  test("o dia desligado da última semana, levado à vista pelo foco, não fica atrás da linha do motivo", async ({
    page,
  }) => {
    await openGallery(page);
    const popup = await openPicker(
      page,
      "Data do pagamento,",
      "Data do pagamento"
    );
    const month = popup.locator("[data-date-month]");
    expect(
      await month.evaluate((box) => box.scrollHeight - box.clientHeight)
    ).toBeGreaterThan(0);
    const last = day(popup, "2026-11-07");
    await last.focus();
    await expect(last).toBeFocused();
    const reason = reasonLine(popup);
    await expect(reason).toBeVisible();
    await expect
      .poll(async () => {
        const dayBox = await last.boundingBox();
        const lineBox = await reason.boundingBox();
        return (lineBox?.y ?? 0) - ((dayBox?.y ?? 0) + (dayBox?.height ?? 0));
      })
      .toBeGreaterThanOrEqual(-1);
  });
});

test.describe("a 320 px, com toque", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { height: 640, width: 320 },
  });

  test("o período cabe: atalhos sem texto cortado, a semana inteira e nada fora da janela", async ({
    page,
  }) => {
    await openGallery(page);
    const popup = await openPicker(page, "Período,", "Período");
    const cut = await popup
      .getByRole("group", { name: "Atalhos do período" })
      .getByRole("button")
      .evaluateAll((buttons) =>
        buttons
          // the text against the box inside the padding (scrollWidth would count the 44 px touch area around it)
          .filter((button) => {
            const text = document.createRange();
            text.selectNodeContents(button);
            const style = getComputedStyle(button);
            const inner =
              button.getBoundingClientRect().width -
              Number.parseFloat(style.paddingLeft) -
              Number.parseFloat(style.paddingRight);
            return text.getBoundingClientRect().width > inner + 0.5;
          })
          .map((button) => button.textContent)
      );
    expect(cut).toEqual([]);
    const box = await popup.boundingBox();
    expect(box?.x).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(320);
    // the last day of the week (a Saturday) inside the window, across
    const saturday = await day(popup, "2026-10-31").boundingBox();
    expect((saturday?.x ?? 0) + (saturday?.width ?? 0)).toBeLessThanOrEqual(
      320
    );
    const sideways = await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth
    );
    expect(sideways).toBeLessThanOrEqual(0);
  });
});

const FUTURE_REASON = "Só depois de hoje";

const footerReason = (popup: Locator) =>
  popup.locator("[data-date-footer]").getByText(FUTURE_REASON, { exact: true });

async function expectAnimationsDone(popup: Locator) {
  await expect
    .poll(() =>
      popup.evaluate(
        (element) => element.getAnimations({ subtree: true }).length
      )
    )
    .toBe(0);
}

const settledHeight = async (popup: Locator) =>
  Math.round((await popup.boundingBox())?.height ?? Number.NaN);

async function openFuturePicker(page: Page) {
  await openGallery(page);
  return openPicker(page, "Data de entrega,", "Data de entrega");
}

async function expectTodayFooterFits(page: Page, popup: Locator) {
  const reason = footerReason(popup);
  const today = popup.getByRole("button", { exact: true, name: "Hoje" });
  await expect(reason).toBeVisible();
  const [popupBox, reasonBox, todayBox] = await Promise.all([
    popup.boundingBox(),
    reason.boundingBox(),
    today.boundingBox(),
  ]);
  expect(popupBox).not.toBeNull();
  expect(reasonBox).not.toBeNull();
  expect(todayBox).not.toBeNull();
  const right = (box: { width: number; x: number } | null) =>
    (box?.x ?? 0) + (box?.width ?? 0);
  expect(reasonBox?.x).toBeGreaterThanOrEqual((popupBox?.x ?? 0) - 0.5);
  expect(right(reasonBox)).toBeLessThanOrEqual((todayBox?.x ?? 0) + 0.5);
  expect(right(todayBox)).toBeLessThanOrEqual(right(popupBox) + 0.5);
  const cut = await popup.evaluate(
    (element) => element.scrollWidth - element.clientWidth
  );
  expect(cut).toBeLessThanOrEqual(0);
  const viewport = page.viewportSize();
  expect(popupBox?.x).toBeGreaterThanOrEqual(0);
  expect(right(popupBox)).toBeLessThanOrEqual(viewport?.width ?? 0);
}

test.describe("Hoje desligado, com o motivo à vista", () => {
  test.use({ viewport: { height: 740, width: 360 } });

  test("o rodapé escreve o motivo, o botão o descreve, segue focável e não escolhe nem fecha", async ({
    page,
  }) => {
    const popup = await openFuturePicker(page);
    const today = popup.getByRole("button", { exact: true, name: "Hoje" });
    await expect(footerReason(popup)).toBeVisible();
    await expect(today).toHaveAttribute("aria-disabled", "true");
    await expect(today).not.toHaveAttribute("disabled");
    await expect(today).toHaveAccessibleDescription(FUTURE_REASON);
    await today.focus();
    await expect(today).toBeFocused();
    await today.click({ force: true });
    await page.keyboard.press("Enter");
    await expect(popup).toBeVisible();
    await expect(trigger(page, "Data de entrega,")).toHaveText("Escolher data");
    await expectTodayFooterFits(page, popup);
  });

  test("o motivo aparece uma vez só, a altura não muda ao focar o dia desligado e o dia segue descrito por ele", async ({
    page,
  }) => {
    const popup = await openFuturePicker(page);
    const off = day(popup, "2026-10-24");
    await expectAnimationsDone(popup);
    const before = await settledHeight(popup);
    expect(before).toBeGreaterThan(0);
    await off.focus();
    await expect(off).toBeFocused();
    await expect(popup.getByText(FUTURE_REASON, { exact: true })).toHaveCount(
      2
    );
    await expect(
      popup.getByText(FUTURE_REASON, { exact: true }).locator("visible=true")
    ).toHaveCount(1);
    await expect(footerReason(popup)).toBeVisible();
    await expect(off).toHaveAccessibleDescription(FUTURE_REASON);
    await expectAnimationsDone(popup);
    expect(await settledHeight(popup)).toBe(before);
  });

  test("com Hoje permitido o rodapé não escreve motivo nenhum", async ({
    page,
  }) => {
    await openGallery(page);
    const popup = await openPicker(
      page,
      "Data do pagamento,",
      "Data do pagamento"
    );
    await expect(
      popup.getByRole("button", { exact: true, name: "Hoje" })
    ).not.toHaveAttribute("aria-disabled");
    await expect(popup.locator("[data-date-footer] p")).toHaveCount(0);
  });
});

test.describe("o painel do período com a frase do 1º dia quebrando", () => {
  for (const size of [
    { fontPixels: 20, height: 740, width: 320 },
    { fontPixels: 16, height: 740, width: 360 },
  ]) {
    test(`período a ${size.width} px com a letra em ${size.fontPixels} px: a frase do 1º dia, com o ano de outro ano, quebra sem mudar a altura do painel`, async ({
      page,
    }) => {
      await page.setViewportSize(size);
      await openGallery(page);
      await page.evaluate((pixels) => {
        document.documentElement.style.fontSize = `${pixels}px`;
      }, size.fontPixels);
      const popup = await openPicker(
        page,
        "Período das vendas,",
        "Período das vendas"
      );
      await expectStill(popup.getByRole("grid").first());
      const before = await panelHeight(popup);

      await touchDay(popup, "2025-10-10");
      await expect(
        popup.getByText("Início 10/10/2025. Escolha o último dia.")
      ).toBeVisible();
      await expectStill(popup.getByRole("grid").first());
      expect(await panelHeight(popup)).toBeCloseTo(before, 1);
    });
  }
});

test.describe("Hoje desligado, a 360 x 600 e a 320 px com fonte de 20 px", () => {
  for (const viewport of [
    { height: 600, width: 360 },
    { height: 640, width: 320 },
  ]) {
    test(`o rodapé cabe a ${viewport.width} x ${viewport.height}, com a fonte em 20 px`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await openGallery(page);
      await page.evaluate(() => {
        document.documentElement.style.fontSize = "20px";
      });
      const popup = await openPicker(
        page,
        "Data de entrega,",
        "Data de entrega"
      );
      await expectTodayFooterFits(page, popup);
      const today = popup.getByRole("button", { exact: true, name: "Hoje" });
      await expect(today).toBeInViewport();
      const bottom =
        ((await popup.boundingBox())?.y ?? 0) +
        ((await popup.boundingBox())?.height ?? 0);
      expect(bottom).toBeLessThanOrEqual(viewport.height);
    });
  }
});

for (const viewport of VIEWPORTS) {
  for (const theme of ["claro", "escuro"] as const) {
    test(`o atalho em uso tem fundo próprio, pela cor computada, a ${viewport.width} px no tema ${theme}`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await openGallery(page, theme);
      const popup = await openPicker(page, "Período,", "Período");
      const shortcuts = popup.getByRole("group", {
        name: "Atalhos do período",
      });
      const pressed = shortcuts.getByRole("button", { name: "Este mês" });
      await expect(pressed).toHaveAttribute("aria-pressed", "true");
      const other = shortcuts.getByRole("button", { name: "Mês passado" });
      await expect(other).toHaveAttribute("aria-pressed", "false");
      await page.mouse.move(0, 0);
      const background = (target: Locator) =>
        target.evaluate((element) => getComputedStyle(element).backgroundColor);
      const marked = await background(pressed);
      expect(marked).not.toBe(await background(other));
      expect(marked).not.toBe(await background(popup));
      expect(marked).not.toBe("rgba(0, 0, 0, 0)");
    });
  }
}

for (const theme of ["claro", "escuro"] as const) {
  test(`axe não acha nada com cada seletor aberto (tema ${theme})`, async ({
    page,
  }) => {
    await openGallery(page, theme);
    expect(await axeFaults(page)).toEqual([]);
    expect(await axeWithOpen(page, "Data do pagamento")).toEqual([]);
    expect(await axeWithOpen(page, "Data do pagamento", "2026-10-25")).toEqual(
      []
    );
    expect(await axeWithOpen(page, "Data de entrega")).toEqual([]);
    expect(await axeWithOpen(page, "Período")).toEqual([]);
  });
}

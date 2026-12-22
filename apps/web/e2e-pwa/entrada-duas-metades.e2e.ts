/// <reference lib="dom" />
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import {
  EMAIL,
  emailField,
  entryStates,
  hold,
  json,
  serveEntry,
  settle,
} from "./ui-entry-states";
import { acceptanceStates, firstAccessStates } from "./ui-account-states";
import { passwordStates } from "./ui-password-states";
import { axeFaults } from "./ui-guardrails/measures";

/**
 * A entrada em duas metades a partir de 1024 px: a metade direita só decora, o bloco fica no meio da altura (o
 * topo é o mesmo em todos os estados e telas, e crescer não o move), e abaixo de 1024 px a página é de uma coluna.
 */
/** 27.25rem, the height of the first state of `/entrar` with the password on, the one the top is computed by. */
const BLOCK = 436;
const MIN_TOP = 32;
/** Below 760 px the card stays where it always was. */
const PHONE_TOP = 32;
/** The screens of one column (acceptance, "Abra a sua loja") from 760 px. */
const ONE_COLUMN_TOP = 96;
const PANEL_GAP = 12;
const TOLERANCE = 1;
const CENTER_TOLERANCE = 16;
const topFor = (height: number) => Math.max(MIN_TOP, (height - BLOCK) / 2);
const ART = '[data-entry-art=""]';
const PHRASE =
  "Vendas, estoque e resultado da sua loja, no celular e sem conexão.";

test.beforeEach(({ browserName }, testInfo) => {
  test.skip(
    browserName !== "chromium" || testInfo.project.name !== "chromium-desktop",
    "layout de desktop, medido uma vez"
  );
});

const cardBox = (page: Page) =>
  page.locator('main [data-slot="card"]').first().boundingBox();

/**
 * The top of the card in the document, not in the window: the actions of the states (fill, click) can leave the
 * page scrolled, which moves the card in the window and not in the layout.
 */
const cardTop = (page: Page) =>
  page
    .locator('main [data-slot="card"]')
    .first()
    .evaluate((card) => card.getBoundingClientRect().top + window.scrollY);

async function open(page: Page, width: number) {
  await page.setViewportSize({ height: 800, width });
  await entryStates.signIn(page);
}

test("a 1023 px a tela é de uma coluna e a metade direita não existe para ninguém", async ({
  page,
}) => {
  await open(page, 1023);
  await expect(page.locator(ART)).toBeHidden();
  await expect(page.getByText(PHRASE)).toBeHidden();
  const box = await cardBox(page);
  expect(box?.width).toBeCloseTo(380, 0);
  const middle = 1023 / 2;
  expect((box?.x ?? 0) + (box?.width ?? 0) / 2).toBeCloseTo(middle, 0);
  expect(box?.y).toBeCloseTo(topFor(800), 0);
});

test("a 1024 px há duas metades: o cartão de 380 px no meio da esquerda, o painel arredondado a 12 px à direita", async ({
  page,
}) => {
  await open(page, 1024);
  const art = page.locator(ART);
  await expect(art).toBeVisible();
  const panel = await art.boundingBox();
  expect(panel).toEqual({
    height: 800 - 2 * PANEL_GAP,
    width: 512 - 2 * PANEL_GAP,
    x: 512 + PANEL_GAP,
    y: PANEL_GAP,
  });
  const card = await cardBox(page);
  expect(card?.width).toBeCloseTo(380, 0);
  expect((card?.x ?? 0) + (card?.width ?? 0) / 2).toBeCloseTo(256, 0);
  expect(card?.y).toBeCloseTo(topFor(800), 0);
  await expect(art.locator('svg[data-skeleton-art="home"]')).toBeVisible();
  await expect(art.getByText(PHRASE)).toBeVisible();
});

const STATES = [
  ["só o Google", entryStates.googleOnly],
  ["entrar", entryStates.signIn],
  ["e-mail incompleto", entryStates.signInEmailIncomplete],
  ["e-mail completo (senha aberta)", entryStates.signInEmailComplete],
  ["preenchido pelo gerenciador", entryStates.signInFilled],
  ["desafio bloqueado", entryStates.signInBlocked],
  ["senha incorreta", entryStates.signInIncorrect],
  ["pausado", entryStates.signInPaused],
  ["sem conexão, sessão acabou", entryStates.signInOffline],
  ["criar conta", entryStates.signUp],
  ["criar conta, aceite faltando", entryStates.signUpAcceptMissing],
  ["criar conta, desafio bloqueado", entryStates.signUpBlocked],
  ["criar conta, regra recusada", entryStates.signUpRuleRefused],
  ["criar conta, confirme seu e-mail", entryStates.signUpConfirm],
] as const;

for (const [name, state] of STATES) {
  test(`o cartão fica no topo do estado inicial, crescer não o move: ${name}`, async ({
    page,
  }) => {
    await page.setViewportSize({ height: 800, width: 1280 });
    await state(page, page.context());
    expect(Math.abs((await cardTop(page)) - topFor(800))).toBeLessThanOrEqual(
      TOLERANCE
    );
  });
}

const FIRST_STATES = [
  ["entrar", entryStates.signIn],
  ["criar conta", entryStates.signUp],
  ["esqueci a senha", passwordStates.forgot],
] as const;

/** What is above the block (the card's top) and below it (under the last line of the column), in the window. */
const spaces = (page: Page) =>
  page.evaluate(() => {
    const column = document.querySelector("main > div") as HTMLElement;
    const card = column.querySelector('[data-slot="card"]') as HTMLElement;
    const last = column.lastElementChild as HTMLElement;
    return {
      above: card.getBoundingClientRect().top,
      below: window.innerHeight - last.getBoundingClientRect().bottom,
    };
  });

for (const [width, height] of [
  [1280, 800],
  [1265, 715],
] as const) {
  for (const [name, state] of FIRST_STATES) {
    test(`a ${width}×${height} o bloco fica no meio da altura, no mesmo topo: ${name}`, async ({
      page,
    }) => {
      await page.setViewportSize({ height, width });
      await state(page);
      const { above, below } = await spaces(page);
      expect(Math.abs(above - below)).toBeLessThanOrEqual(CENTER_TOLERANCE);
      expect(Math.abs(above - topFor(height))).toBeLessThanOrEqual(TOLERANCE);
    });
  }
}

test("o topo vale do primeiro quadro em diante, inclusive na verificação da sessão", async ({
  page,
}) => {
  await page.setViewportSize({ height: 800, width: 1280 });
  await serveEntry(page);
  // the last route wins: the check of the session does not answer until the test says so
  let release: () => void = () => undefined;
  const answered = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/auth/get-session", async (route) => {
    await answered;
    await route.fulfill(json(200, null));
  });
  await page.addInitScript(() => {
    const tops: number[] = [];
    Object.assign(window, { cardTops: tops });
    const read = () => {
      let node = document.querySelector<HTMLElement>('main [data-slot="card"]');
      if (node) {
        // the offsets of the layout: the card fades in rising, and a transform is not a move
        let top = 0;
        while (node) {
          top += node.offsetTop;
          node = node.offsetParent as HTMLElement | null;
        }
        tops.push(top);
      }
      requestAnimationFrame(read);
    };
    requestAnimationFrame(read);
  });
  await page.goto("/entrar");
  await page.getByText("Verificando se você já entrou…").waitFor();
  const checking = await cardTop(page);
  release();
  await emailField(page).waitFor();
  await settle(page);
  expect(Math.abs(checking - topFor(800))).toBeLessThanOrEqual(TOLERANCE);
  const tops = await page.evaluate(
    () => (window as unknown as { cardTops: number[] }).cardTops
  );
  expect(tops.length).toBeGreaterThan(1);
  expect(tops.filter((top) => Math.abs(top - topFor(800)) > TOLERANCE)).toEqual(
    []
  );
});

test("a 1280 × 500 o topo fica em 32 px ou mais e tudo se alcança rolando", async ({
  page,
}) => {
  await page.setViewportSize({ height: 500, width: 1280 });
  await entryStates.signInIncorrect(page);
  expect(await cardTop(page)).toBeGreaterThanOrEqual(MIN_TOP - TOLERANCE);
  const privacy = page.getByRole("link", { name: "Política de Privacidade" });
  await privacy.scrollIntoViewIfNeeded();
  await expect(privacy).toBeInViewport({ ratio: 1 });
});

test("numa janela mais baixa que o bloco, o topo para em 32 px", async ({
  page,
}) => {
  await page.setViewportSize({ height: 400, width: 1280 });
  await entryStates.signIn(page);
  expect(Math.abs((await cardTop(page)) - MIN_TOP)).toBeLessThanOrEqual(
    TOLERANCE
  );
});

// `md:` is in rem too: at 1280 px this letter gives the page of the phone, at 1600 px the centered one at its floor
for (const width of [1280, 1600]) {
  test(`a ${width} × 800 com a letra do navegador em 200%, o topo cai no mínimo e a página rola`, async ({
    page,
  }) => {
    await page.setViewportSize({ height: 800, width });
    const session = await page.context().newCDPSession(page);
    await session.send("Page.setFontSizes", {
      fontSizes: { fixed: 32, standard: 32 },
    });
    await entryStates.signIn(page);
    // 2rem, which is 64 px with this letter
    expect(Math.abs((await cardTop(page)) - 2 * 32)).toBeLessThanOrEqual(
      TOLERANCE
    );
    expect(
      await page.evaluate(
        () => document.documentElement.scrollHeight - window.innerHeight
      )
    ).toBeGreaterThan(0);
  });
}

for (const [name, state] of [
  ["a senha aberta", entryStates.signInEmailComplete],
  ["o aviso de erro", entryStates.signInIncorrect],
] as const) {
  test(`a 1265 × 715, com ${name}, "Entrar" fica inteiro à vista sem rolar`, async ({
    page,
  }) => {
    await page.setViewportSize({ height: 715, width: 1265 });
    await state(page);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await expect(
      page.getByRole("button", { exact: true, name: "Entrar" })
    ).toBeInViewport({ ratio: 1 });
  });
}

test("abaixo de 760 px o cartão continua a 32 px do alto", async ({ page }) => {
  await page.setViewportSize({ height: 740, width: 360 });
  await entryStates.signIn(page);
  expect(Math.abs((await cardTop(page)) - PHONE_TOP)).toBeLessThanOrEqual(
    TOLERANCE
  );
});

for (const width of [360, 1280]) {
  test(`a ${width} px a marca fica no meio do cartão, o título e o campo à esquerda`, async ({
    page,
  }) => {
    await page.setViewportSize({ height: 800, width });
    await entryStates.signIn(page);
    const card = await cardBox(page);
    const brand = page.locator("main p", { hasText: "Polaris" }).first();
    const mark = await brand.boundingBox();
    expect((mark?.x ?? 0) + (mark?.width ?? 0) / 2).toBeCloseTo(
      (card?.x ?? 0) + (card?.width ?? 0) / 2,
      0
    );
    const title = await page.getByRole("heading", { level: 1 }).boundingBox();
    const field = await emailField(page).boundingBox();
    expect(title?.x ?? 0).toBeLessThan(mark?.x ?? 0);
    expect(Math.abs((title?.x ?? 0) - (field?.x ?? 0))).toBeLessThanOrEqual(2);
  });
}

test("numa janela baixa, o desenho e a frase não saem do painel", async ({
  page,
}) => {
  await page.setViewportSize({ height: 400, width: 1280 });
  await entryStates.signIn(page);
  const panel = await page.locator(ART).boundingBox();
  expect(panel?.height).toBe(400 - 2 * PANEL_GAP);
  const inside = await Promise.all(
    [
      page.locator(ART).locator("svg[data-skeleton-art]"),
      page.locator(ART).getByText(PHRASE),
    ].map((part) => part.boundingBox())
  );
  for (const box of inside) {
    expect(box?.y ?? 0).toBeGreaterThanOrEqual(panel?.y ?? 0);
    expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(
      (panel?.y ?? 0) + (panel?.height ?? 0)
    );
  }
});

test("o painel tem o mesmo lugar e o mesmo raio na espera e na reserva", async ({
  page,
}) => {
  // read in the page, one frame at a time: the wait ends by itself after 3 s, so it is not measured from outside
  await page.addInitScript(() => {
    const seen: Record<string, unknown> = {};
    Object.assign(window, { artSeen: seen });
    const read = () => {
      const element = document.querySelector<HTMLElement>("[data-entry-art]");
      const state = element?.dataset.artState;
      if (element && state) {
        const { height, width, x, y } = element.getBoundingClientRect();
        seen[state] = {
          box: { height, width, x, y },
          radius: getComputedStyle(element).borderRadius,
        };
      }
      requestAnimationFrame(read);
    };
    requestAnimationFrame(read);
  });
  await page.route("**/api/public/entry-art", hold);
  await page.setViewportSize({ height: 800, width: 1280 });
  await serveEntry(page);
  await page.goto("/entrar");
  const panel = page.locator(ART);
  await expect(panel).toHaveAttribute("data-art-state", "reserve", {
    timeout: 6000,
  });
  await settle(page);
  // the radius of `rounded-xl`, read from a probe of the same theme
  const radius = await panel.evaluate((element) => {
    const probe = document.createElement("span");
    probe.className = "rounded-xl";
    element.append(probe);
    const value = getComputedStyle(probe).borderRadius;
    probe.remove();
    return value;
  });
  expect(radius).not.toBe("0px");
  const expected = {
    box: {
      height: 800 - 2 * PANEL_GAP,
      width: 640 - 2 * PANEL_GAP,
      x: 640 + PANEL_GAP,
      y: PANEL_GAP,
    },
    radius,
  };
  expect(
    await page.evaluate(
      () => (window as unknown as { artSeen: unknown }).artSeen
    )
  ).toEqual({ reserve: expected, waiting: expected });
});

const ONE_COLUMN = [
  ["o aceite", acceptanceStates.first, ONE_COLUMN_TOP],
  ['"Abra a sua loja"', firstAccessStates.empty, ONE_COLUMN_TOP],
] as const;

for (const [name, state, top] of ONE_COLUMN) {
  test(`a tela de uma coluna fica como antes, com a marca à esquerda: ${name}`, async ({
    page,
  }) => {
    await page.setViewportSize({ height: 800, width: 1280 });
    await state(page);
    await expect(page.locator(ART)).toHaveCount(0);
    expect(Math.abs((await cardTop(page)) - top)).toBeLessThanOrEqual(
      TOLERANCE
    );
    const brand = await page
      .locator("main p", { hasText: "Polaris" })
      .first()
      .boundingBox();
    const title = await page.getByRole("heading", { level: 1 }).boundingBox();
    expect(Math.abs((brand?.x ?? 0) - (title?.x ?? 0))).toBeLessThanOrEqual(
      TOLERANCE
    );
  });
}

test("o texto legal, de uma coluna, continua a 32 px do alto", async ({
  page,
}) => {
  await page.setViewportSize({ height: 800, width: 1280 });
  await serveEntry(page);
  await page.goto("/termos");
  await page.locator('main [data-slot="card"]').first().waitFor();
  await settle(page);
  await expect(page.locator(ART)).toHaveCount(0);
  expect(Math.abs((await cardTop(page)) - PHONE_TOP)).toBeLessThanOrEqual(
    TOLERANCE
  );
});

test("a metade direita não tem nada focável nem nome acessível, e o Tab é o de uma coluna", async ({
  page,
}) => {
  await open(page, 1280);
  const art = await page.evaluate((selector) => {
    const root = document.querySelector(selector);
    return {
      focusable: root?.querySelectorAll(
        'a, button, input, select, textarea, [tabindex], [contenteditable=""], [contenteditable="true"]'
      ).length,
      hidden: root?.getAttribute("aria-hidden"),
      named: root?.querySelectorAll("[aria-label], [aria-labelledby], title")
        .length,
    };
  }, ART);
  expect(art).toEqual({ focusable: 0, hidden: "true", named: 0 });

  const activeName = () =>
    page.evaluate(() => {
      const active = document.activeElement as HTMLElement | null;
      return active?.closest("[data-entry-art]")
        ? "ART"
        : ((active?.textContent?.trim() ||
            active?.getAttribute("aria-label") ||
            active?.tagName) ??
            "");
    });
  const order = async () => {
    await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());
    return [1, 2, 3, 4, 5, 6].reduce(
      async (done, _step) => {
        const names = await done;
        await page.keyboard.press("Tab");
        return [...names, await activeName()];
      },
      Promise.resolve([] as string[])
    );
  };
  const wide = await order();
  expect(wide).not.toContain("ART");
  await open(page, 1023);
  expect(await order()).toEqual(wide);
  expect(await axeFaults(page)).toEqual([]);
});

const PASSWORD_PAGES = [
  ["esqueci a senha", passwordStates.forgot],
  ["redefinir senha", passwordStates.reset],
  ["confirmar e-mail", passwordStates.confirmNoLink],
  ["liberar a entrada", passwordStates.unlockNoLink],
] as const;

for (const [name, state] of PASSWORD_PAGES) {
  test(`a tela de senha tem as duas metades e o cartão no mesmo topo: ${name}`, async ({
    page,
  }) => {
    await page.setViewportSize({ height: 800, width: 1280 });
    await state(page);
    await expect(page.locator(ART)).toBeVisible();
    expect(Math.abs((await cardTop(page)) - topFor(800))).toBeLessThanOrEqual(
      TOLERANCE
    );
    const box = await cardBox(page);
    expect((box?.x ?? 0) + (box?.width ?? 0) / 2).toBeCloseTo(320, 0);
  });
}

async function mediaRequestsAt(page: Page, width: number) {
  const fresh = await page.context().newPage();
  const urls: string[] = [];
  fresh.on("request", (request) => {
    const type = request.resourceType();
    if (type === "image" || type === "font" || type === "media") {
      urls.push(`${type} ${request.url()}`);
    }
  });
  await fresh.setViewportSize({ height: 800, width });
  await entryStates.signIn(fresh);
  await fresh.close();
  return urls;
}

test("nenhuma requisição a mais: nem imagem, nem fonte, nem mídia a 1280 px em relação a 1023 px", async ({
  page,
}) => {
  const [narrow, wide] = await Promise.all([
    mediaRequestsAt(page, 1023),
    mediaRequestsAt(page, 1280),
  ]);
  expect(wide).toEqual(narrow);
});

test("zoom de 200% a 1280 px (640 px úteis): cai numa coluna, sem rolagem horizontal", async ({
  page,
}) => {
  await open(page, 640);
  await expect(page.locator(ART)).toBeHidden();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth
  );
  expect(overflow).toBeLessThanOrEqual(0);
  const box = await cardBox(page);
  expect((box?.x ?? 0) + (box?.width ?? 0) / 2).toBeCloseTo(320, 0);
});

for (const scheme of ["light", "dark"] as const) {
  test(`a frase usa --foreground sobre --sidebar, tema ${scheme} (a razão está em contraste-v5.1.md)`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await open(page, 1280);
    const painted = await page.locator(ART).evaluate((element) => {
      const resolve = (
        property: "background-color" | "color",
        token: string
      ) => {
        const probe = document.createElement("span");
        probe.style.setProperty(property, `var(${token})`);
        element.append(probe);
        const value = getComputedStyle(probe).getPropertyValue(property);
        probe.remove();
        return value;
      };
      const phrase = element.querySelector("p") as HTMLElement;
      return {
        background: getComputedStyle(element).backgroundColor,
        expectedBackground: resolve("background-color", "--sidebar"),
        expectedText: resolve("color", "--foreground"),
        text: getComputedStyle(phrase).color,
      };
    });
    expect(painted.background).toBe(painted.expectedBackground);
    expect(painted.text).toBe(painted.expectedText);
  });
}

/** The picture of the Admin (ADR 0108): the list and the two files answered by the test, no manifest anywhere. */
const LIST = "**/api/public/entry-art";
const FILES = "**/api/public/entry-art/*/*";
const ART_PATH = /\/api\/public\/entry-art(?:\/|$)/;
const PICTURE_A = "0b3f7a52-6c1d-4e8a-9f20-1d2c3b4a5e6f";
const PICTURE_B = "7d1e2f30-4a5b-4c6d-8e7f-90a1b2c3d4e5";
/** A real image (1×1, PNG): the panel only needs something the browser decodes. */
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64"
);

const pictureOf = (id: string) => ({
  focus: "center",
  id,
  large: { height: 2000, width: 1600 },
  small: { height: 1000, width: 800 },
});

async function serveList(page: Page, ids: readonly string[]) {
  await page.route(LIST, (route) =>
    route.fulfill({
      body: JSON.stringify({ images: ids.map(pictureOf), version: 4 }),
      contentType: "application/json",
    })
  );
}

function artRequests(page: Page) {
  const seen: string[] = [];
  page.on("request", (request) => {
    if (ART_PATH.test(new URL(request.url()).pathname)) {
      seen.push(new URL(request.url()).pathname);
    }
  });
  return seen;
}

const art = (page: Page) => page.locator(ART);

test("a 1023 px nenhum pedido a /api/public/entry-art: a decisão é o desenho, já no primeiro desenho", async ({
  page,
}) => {
  const seen = artRequests(page);
  await serveList(page, [PICTURE_A]);
  await open(page, 1023);
  await expect(art(page)).toHaveAttribute("data-art-state", "reserve");
  await page.setViewportSize({ height: 800, width: 1280 });
  await expect(art(page)).toBeVisible();
  await expect(art(page)).toHaveAttribute("data-art-state", "reserve");
  expect(seen).toEqual([]);
});

test("a 1024 px o formulário aparece e aceita digitação com a lista atrasada; aos 3 s entra o desenho", async ({
  page,
}) => {
  let release: () => void = () => undefined;
  const answered = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(LIST, async (route) => {
    await answered;
    await route
      .fulfill({
        body: JSON.stringify({ images: [pictureOf(PICTURE_A)], version: 4 }),
        contentType: "application/json",
      })
      .catch(() => undefined);
  });
  await page.setViewportSize({ height: 800, width: 1024 });
  await serveEntry(page);
  const listAsked = page.waitForRequest(ART_PATH);
  await page.goto("/entrar");
  await page.getByRole("heading", { level: 1, name: "Entrar" }).waitFor();
  await listAsked;
  await emailField(page).fill(EMAIL);
  await expect(emailField(page)).toHaveValue(EMAIL);
  await expect(art(page)).toHaveAttribute("data-art-state", "waiting");
  await expect(art(page)).toHaveAttribute("data-art-state", "reserve", {
    timeout: 6000,
  });
  release();
  await expect(art(page).locator("svg[data-skeleton-art]")).toBeVisible();
  await expect(art(page).locator("img")).toHaveCount(0);
});

test("com imagem: a do dia entra sobre o painel sem mover nada, sem a frase, decorativa", async ({
  page,
}) => {
  const seen = artRequests(page);
  await serveList(page, [PICTURE_A]);
  await page.route(FILES, (route) =>
    route.fulfill({ body: PIXEL, contentType: "image/png" })
  );
  await page.setViewportSize({ height: 800, width: 1280 });
  await serveEntry(page);
  await page.goto("/entrar");
  const card = page.locator('main [data-slot="card"]').first();
  await card.waitFor();
  const before = {
    card: await card.boundingBox(),
    panel: await art(page).boundingBox(),
  };
  await expect(art(page)).toHaveAttribute("data-art-state", "shown");
  await settle(page);
  const image = art(page).locator("img");
  await expect(image).toBeVisible();
  expect(await card.boundingBox()).toEqual(before.card);
  expect(await art(page).boundingBox()).toEqual(before.panel);
  const frame = await image.boundingBox();
  expect(frame).toMatchObject({
    height: 800 - 24,
    width: 640 - 24,
    x: 640 + 12,
    y: 12,
  });
  // the picture has straight corners: the panel rounds them by clipping it
  const panel = await art(page).evaluate((element) => {
    const probe = document.createElement("span");
    probe.className = "rounded-xl";
    element.append(probe);
    const rounded = getComputedStyle(probe).borderRadius;
    probe.remove();
    const { borderRadius, overflow } = getComputedStyle(element);
    return { borderRadius, overflow, rounded };
  });
  expect(panel.rounded).not.toBe("0px");
  expect(panel.borderRadius).toBe(panel.rounded);
  expect(panel.overflow).toBe("hidden");
  await expect(art(page).getByText(PHRASE)).toHaveCount(0);
  await expect(image).toHaveAttribute("alt", "");
  await expect(art(page)).toHaveAttribute("aria-hidden", "true");
  expect(seen.filter((path) => path !== "/api/public/entry-art")).toEqual([
    `/api/public/entry-art/${PICTURE_A}/small`,
  ]);
});

test("a imagem que falha deixa o desenho e a frase", async ({ page }) => {
  await serveList(page, [PICTURE_A]);
  await page.route(FILES, (route) =>
    route.fulfill({ body: "{}", contentType: "application/json", status: 404 })
  );
  await page.setViewportSize({ height: 800, width: 1280 });
  await serveEntry(page);
  await page.goto("/entrar");
  await expect(art(page)).toHaveAttribute("data-art-state", "reserve");
  await expect(art(page).locator("img")).toHaveCount(0);
  await expect(art(page).getByText(PHRASE)).toBeVisible();
  await expect(art(page).locator("svg[data-skeleton-art]")).toBeVisible();
});

test("com movimento reduzido: uma imagem só, sem troca e sem esmaecimento", async ({
  page,
}) => {
  const seen = artRequests(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await serveList(page, [PICTURE_A, PICTURE_B]);
  await page.route(FILES, (route) =>
    route.fulfill({ body: PIXEL, contentType: "image/png" })
  );
  await page.setViewportSize({ height: 800, width: 1280 });
  await serveEntry(page);
  await page.goto("/entrar");
  await expect(art(page)).toHaveAttribute("data-art-state", "shown");
  const image = art(page).locator("img");
  await expect(image).toHaveCount(1);
  const fade = await image.evaluate((element) => {
    const style = getComputedStyle(element.parentElement as HTMLElement);
    return { duration: style.transitionDuration, opacity: style.opacity };
  });
  // the theme turns every transition to 0.01 ms under reduced motion
  expect(fade.opacity).toBe("1");
  expect(Number.parseFloat(fade.duration)).toBeLessThan(0.001);
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
  expect(seen.filter((path) => path !== "/api/public/entry-art")).toHaveLength(
    1
  );
});

test("sem conexão: o desenho, sem pedir a lista", async ({ page }) => {
  const seen = artRequests(page);
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, "onLine", {
      configurable: true,
      get: () => false,
    });
  });
  await serveList(page, [PICTURE_A]);
  await page.setViewportSize({ height: 800, width: 1280 });
  await serveEntry(page);
  await page.goto("/entrar");
  await page.getByRole("heading", { level: 1, name: "Entrar" }).waitFor();
  await expect(art(page)).toHaveAttribute("data-art-state", "reserve");
  await expect(art(page).getByText(PHRASE)).toBeVisible();
  expect(seen).toEqual([]);
});

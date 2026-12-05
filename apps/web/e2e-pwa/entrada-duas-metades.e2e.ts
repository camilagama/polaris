/// <reference lib="dom" />
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import {
  EMAIL,
  emailField,
  entryStates,
  serveEntry,
  settle,
} from "./ui-entry-states";
import { passwordStates } from "./ui-password-states";
import { axeFaults } from "./ui-guardrails/measures";

/**
 * A entrada em duas metades a partir de 1024 px: a metade direita só decora, o cartão fica onde estava (no
 * alto, a 96 px) em todos os estados, e abaixo de 1024 px a página é de uma coluna.
 */
const CARD_TOP = 96;
const TOLERANCE = 1;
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
 * The top of the card in the document, not in the window: the actions of the states (fill, click) scroll the page
 * while the password region is still opening and leave it scrolled, which moves the card in the window and not in
 * the layout.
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
  expect(box?.y).toBeCloseTo(CARD_TOP, 0);
});

test("a 1024 px há duas metades: o cartão de 380 px no alto da esquerda, o painel de altura inteira à direita", async ({
  page,
}) => {
  await open(page, 1024);
  const art = page.locator(ART);
  await expect(art).toBeVisible();
  const panel = await art.boundingBox();
  expect(panel).toMatchObject({ height: 800, width: 512, x: 512, y: 0 });
  const card = await cardBox(page);
  expect(card?.width).toBeCloseTo(380, 0);
  expect((card?.x ?? 0) + (card?.width ?? 0) / 2).toBeCloseTo(256, 0);
  expect(card?.y).toBeCloseTo(CARD_TOP, 0);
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
  test(`o cartão fica a 96 px do topo, crescer não o move: ${name}`, async ({
    page,
  }) => {
    await page.setViewportSize({ height: 800, width: 1280 });
    await state(page, page.context());
    expect(Math.abs((await cardTop(page)) - CARD_TOP)).toBeLessThanOrEqual(
      TOLERANCE
    );
  });
}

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
  test(`a tela de senha tem as duas metades e o cartão a 96 px: ${name}`, async ({
    page,
  }) => {
    await page.setViewportSize({ height: 800, width: 1280 });
    await state(page);
    await expect(page.locator(ART)).toBeVisible();
    expect(Math.abs((await cardTop(page)) - CARD_TOP)).toBeLessThanOrEqual(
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

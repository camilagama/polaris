/// <reference lib="dom" />
import { readdirSync } from "node:fs";
import { dirname } from "node:path";
import type { Locator, Page, Request } from "@playwright/test";
import { expect, test } from "@playwright/test";
import {
  VISUAL_BROWSER_VERSION,
  VISUAL_WS_ENV,
} from "../scripts/visual-browser";
import { SLOW_READ_TEXT } from "../src/lib/read-wait-text";
import {
  COLOR_SCHEME,
  SCREENS,
  type UiContext,
  type UiScreen,
  VIEWPORTS,
} from "./ui-screens";

/**
 * Visual regression: one state per screen of `ui-screens.ts`, plus the error and empty states the guardrails already
 * measure, at 360 (phone, touch) and 1280 (mouse) px, in the light and dark themes, against the baselines in
 * `ui-visual.e2e.ts-snapshots/`. The browser is the Chromium of the pinned Playwright image
 * (`scripts/visual-browser.ts`); `cd apps/web && bun run test:visual:update` draws the baselines again in
 * that image (docs/runbooks/testes-de-tela.md, "Regressão visual").
 *
 * What makes two runs draw the same pixels: the image, the app's own fonts awaited, no animation, caret or motion,
 * the network idle plus one frame, the page clock fixed in the São Paulo zone, and the fixed fixtures of the states.
 */

/** The states, by their name in `SCREENS`, and the name of their baseline files. */
const VISUAL_STATES = [
  ["entrar", "entrar"],
  ["entrar senha incorreta", "entrar-senha-incorreta"],
  ["criar conta", "criar-conta"],
  ["esqueci a senha", "esqueci-a-senha"],
  ["esqueci a senha enviado", "esqueci-a-senha-enviado"],
  ["texto legal não abriu", "texto-legal-erro"],
  ["primeiro acesso", "primeiro-acesso"],
  ["aceite", "aceite"],
  ["venda com itens", "venda-com-itens"],
  ["venda erro nos campos", "venda-erro-nos-campos"],
  ["estoque lista", "estoque-lista"],
  ["estoque lista com saldo baixo", "estoque-lista-com-saldo-baixo"],
  ["estoque vazio", "estoque-vazio"],
  ["estoque erro ao ler", "estoque-erro"],
  ["estoque carregando", "estoque-carregando"],
  ["despesas lista", "despesas-lista"],
  ["despesas carregando", "despesas-carregando"],
  ["despesas vazio", "despesas-vazio"],
  ["despesas erro ao ler", "despesas-erro"],
  ["resultado mês incompleto e gráfico de vendas", "resultado-grafico"],
  ["resultado sem dados", "resultado-vazio"],
  ["resultado carregando", "resultado-carregando"],
  ["resultado erro ao ler", "resultado-erro"],
  ["início com vendas", "inicio-com-vendas"],
  ["início com vendas e sem meta", "inicio-sem-meta"],
  ["início com saldo baixo", "inicio-saldo-baixo"],
  ["início com a meta batida", "inicio-meta-batida"],
  ["início erro nos números", "inicio-erro"],
  ["início carregando", "inicio-carregando"],
  ["assinatura oferta com Pix", "assinatura-oferta"],
  ["histórico lista", "historico-lista"],
  ["histórico carregando", "historico-carregando"],
  ["histórico erro ao ler", "historico-erro"],
  ["detalhe da venda aberto", "detalhe-da-venda"],
  ["peças do shell 404", "shell-404"],
  ["peças do shell falha da tela", "shell-falha-da-tela"],
  ["peças do shell loja que não abriu", "shell-loja-nao-abriu"],
  ["peças do shell acesso sem internet vencido", "shell-acesso-vencido"],
  ["produtos lista", "produtos-lista"],
  ["produtos vazio", "produtos-vazio"],
  ["clientes lista", "clientes-lista"],
  ["clientes vazio", "clientes-vazio"],
  ["produtos novo produto num passo só", "dialogo-produto-novo"],
  ["produtos excluir arquivado", "dialogo-apagar-produto"],
  ["peças do shell sair com trabalho a perder", "dialogo-sair"],
  ["importar planilha passo do arquivo, sem arquivo", "importar-produtos"],
  ["clientes importar planilha, passo do arquivo", "importar-clientes"],
  [
    "importar planilha entrada de estoque, passo do arquivo",
    "importar-entrada-estoque",
  ],
  ["catálogo público no ar", "catalogo-no-ar"],
  ["perfis de pagamento lista", "pagamento-lista"],
  [
    "perfis de pagamento descartando o que foi preenchido",
    "pagamento-descartar",
  ],
  ["aparelhos lista", "aparelhos-lista"],
  ["pendências vazio", "pendencias-vazio"],
  ["pendências com itens", "pendencias-com-itens"],
  ["ajuda", "ajuda"],
  ["trocar senha", "trocar-senha"],
  ["seus dados com cópias", "seus-dados"],
  ["configurações lista", "configuracoes"],
  ["configurações estoque", "configuracoes-estoque"],
  ["venda pagamento dividido", "venda-dividida"],
  ["resultado metas", "resultado-metas"],
  ["assinatura Pro ativo", "assinatura-pro-ativo"],
  ["loja encerrada recuperável sem cópias", "loja-encerrada-sem-copias"],
  ["loja encerrada recuperável com cópia", "loja-encerrada-com-copia"],
] as const;

/**
 * The regions that change by nature, hidden from the comparison: the only masks of the spec. Each entry names the
 * baseline file and why.
 */
const MASKS: Partial<
  Record<(typeof VISUAL_STATES)[number][1], (page: Page) => Locator[]>
> = {};

/** The page clock of every state that does not fix its own (`ui-home-states.ts` and others set theirs on top). */
const CLOCK = new Date("2026-10-23T15:00:00.000Z");

const CONTEXTS = [
  { theme: "claro", touch: true, viewport: "360" },
  { theme: "escuro", touch: true, viewport: "360" },
  { theme: "claro", touch: false, viewport: "1280" },
  { theme: "escuro", touch: false, viewport: "1280" },
] as const;

/** The Início is also drawn at the widths where its grid changes shape (de 640 a 959 px de conteúdo e a faixa do meio). */
const HOME_FILES: readonly string[] = ["inicio-com-vendas", "inicio-sem-meta"];
const HOME_CONTEXTS = [
  { theme: "claro", touch: false, viewport: "760" },
  { theme: "escuro", touch: false, viewport: "760" },
  { theme: "claro", touch: false, viewport: "1024" },
  { theme: "escuro", touch: false, viewport: "1024" },
] as const;

/** The frame of the entry (title, help line under the card, legal links) at the widths where its columns and its spacing change. */
const ENTRY_FILES: readonly string[] = [
  "entrar",
  "criar-conta",
  "esqueci-a-senha",
  "esqueci-a-senha-enviado",
];
const ENTRY_CONTEXTS = [
  { theme: "claro", touch: false, viewport: "760" },
  { theme: "escuro", touch: false, viewport: "760" },
  { theme: "claro", touch: false, viewport: "1024" },
  { theme: "escuro", touch: false, viewport: "1024" },
  { theme: "claro", touch: false, viewport: "1440" },
  { theme: "escuro", touch: false, viewport: "1440" },
] as const;

/**
 * The states whose strip of tabs (`ScreenTabList` and `ScreenTabTrigger`) is whole on a phone are also drawn at 320 px,
 * where the tabs get the narrowest padding and a label that wraps or is cut shows. Out of it: Configurações (below
 * 760 px it is a menu of rows, with no strip), the Produtos and Categorias states (the lab draws the list without the
 * strip) and Despesas (its three tabs do not fit in 320 px and the strip cuts the last one at its edge; the list of
 * Despesas has its own 320 px image below, for the line of the month, the state filter and "Filtrar").
 */
const TABS_FILES: readonly string[] = ["resultado-vazio"];
const TABS_CONTEXTS = [
  { theme: "claro", touch: true, viewport: "320" },
  { theme: "escuro", touch: true, viewport: "320" },
] as const;

/** The list of Despesas at 320 px, light only: the shared line (month, state filter, "Filtrar") and the strip that cuts its third tab. */
const EXPENSES_FILES: readonly string[] = ["despesas-lista"];
const EXPENSES_CONTEXTS = [
  { theme: "claro", touch: true, viewport: "320" },
] as const;

/**
 * Ajuda, Trocar senha, Seus dados and Configurações are drawn in the state with data only, at the two themes of the wide
 * screen and in the light one of the phone: the frame of their blocks shows from 760 px, and Configurações on a phone
 * is a list of rows, a drawing of its own.
 */
const BLOCK_FILES: readonly string[] = [
  "ajuda",
  "trocar-senha",
  "seus-dados",
  "configuracoes",
];
const BLOCK_CONTEXTS = [
  { theme: "claro", touch: false, viewport: "1280" },
  { theme: "escuro", touch: false, viewport: "1280" },
  { theme: "claro", touch: true, viewport: "360" },
] as const;

/** The Início with sales is the densest screen of the app: it is also drawn at 320 px, where its blocks and tiles are tightest. */
const HOME_320_FILES: readonly string[] = ["inicio-com-vendas"];
const NARROW_320_CONTEXTS = [
  { theme: "claro", touch: true, viewport: "320" },
  { theme: "escuro", touch: true, viewport: "320" },
] as const;

/**
 * The offer of the Assinatura, the shell's expired offline access and the Pendências, empty and with refused items, are also
 * drawn at 320 px, the narrowest width the app promises, where the offer's plan card, the notice, the empty message and
 * the rows of refused items are tightest.
 */
const NARROW_320_FILES: readonly string[] = [
  "assinatura-oferta",
  "shell-acesso-vencido",
  "pendencias-vazio",
  "pendencias-com-itens",
];

/** The chart of the Resultado at the widths where the side menu squeezes the content (760 and 1024 px), and its goals at 760 px. */
const RESULT_CHART_FILES: readonly string[] = ["resultado-grafico"];
const RESULT_GOALS_FILES: readonly string[] = ["resultado-metas"];
const RESULT_GOALS_CONTEXTS = [
  { theme: "claro", touch: false, viewport: "760" },
  { theme: "escuro", touch: false, viewport: "760" },
] as const;
/** The lists of the Estoque, of Aparelhos, of Clientes, of Produtos, of the Histórico and of Formas de receber at 760 px, where the side menu squeezes the content and the lists have their own line. */
const LIST_760_FILES: readonly string[] = [
  "estoque-lista",
  "aparelhos-lista",
  "clientes-lista",
  "produtos-lista",
  "historico-lista",
  "pagamento-lista",
];
const LIST_760_CONTEXTS = [
  { theme: "claro", touch: false, viewport: "760" },
  { theme: "escuro", touch: false, viewport: "760" },
] as const;
const RESULT_CHART_CONTEXTS = [
  ...RESULT_GOALS_CONTEXTS,
  { theme: "claro", touch: false, viewport: "1024" },
  { theme: "escuro", touch: false, viewport: "1024" },
] as const;

const standardContextsOf = (file: string): readonly UiContext[] => [
  ...CONTEXTS,
  ...(HOME_FILES.includes(file) ? HOME_CONTEXTS : []),
  ...(ENTRY_FILES.includes(file) ? ENTRY_CONTEXTS : []),
  ...(HOME_320_FILES.includes(file) ? NARROW_320_CONTEXTS : []),
  ...(NARROW_320_FILES.includes(file) ? NARROW_320_CONTEXTS : []),
  ...(RESULT_CHART_FILES.includes(file) ? RESULT_CHART_CONTEXTS : []),
  ...(RESULT_GOALS_FILES.includes(file) ? RESULT_GOALS_CONTEXTS : []),
  ...(LIST_760_FILES.includes(file) ? LIST_760_CONTEXTS : []),
  ...(TABS_FILES.includes(file) ? TABS_CONTEXTS : []),
  ...(EXPENSES_FILES.includes(file) ? EXPENSES_CONTEXTS : []),
];

/** The question of the discard in the form of a payment profile is drawn on the phone only: the order of its footer is what changes there. */
const PHONE_ONLY_FILES: readonly string[] = ["pagamento-descartar"];
const PHONE_CONTEXTS = CONTEXTS.filter(({ viewport }) => viewport === "360");

/** The dialogs and the importers are drawn over their screen on the phone (touch) and at 760 px, and nowhere else: the shape of the box changes between the two. The exception is `dialogo-sair`: it is the panel of the shell pieces gallery (`/ui-pecas-do-shell?estado=sair`), on an empty background. */
const DIALOG_FILES: readonly string[] = [
  "dialogo-produto-novo",
  "dialogo-apagar-produto",
  "dialogo-sair",
  "importar-produtos",
  "importar-clientes",
  "importar-entrada-estoque",
];
const DIALOG_CONTEXTS = [
  ...PHONE_CONTEXTS,
  { theme: "claro", touch: false, viewport: "760" },
  { theme: "escuro", touch: false, viewport: "760" },
] as const;

const contextsOf = (file: string): readonly UiContext[] => {
  if (DIALOG_FILES.includes(file)) {
    return DIALOG_CONTEXTS;
  }
  if (PHONE_ONLY_FILES.includes(file)) {
    return PHONE_CONTEXTS;
  }
  return BLOCK_FILES.includes(file) ? BLOCK_CONTEXTS : standardContextsOf(file);
};

const SCREENSHOT = {
  animations: "disabled",
  caret: "hide",
  maxDiffPixels: 0,
  scale: "css",
  threshold: 0.02,
  // two equal screenshots in a row of a tall page take more than the default 5 s on a loaded runner
  timeout: 20_000,
} as const;

function screenNamed(name: string): UiScreen {
  const screen = SCREENS.find((candidate) => candidate.name === name);
  if (!screen) {
    throw new Error(`ui-screens.ts has no state named "${name}"`);
  }
  return screen;
}

// a renamed state fails the load of the file, not a silent hole in the matrix
const STATES = VISUAL_STATES.map(([name, file]) => ({
  file,
  screen: screenNamed(name),
}));

// a name in LIST_760_FILES that is no state would draw nothing and pass
const UNKNOWN_760_FILES = LIST_760_FILES.filter(
  (file) => !STATES.some((state) => state.file === file)
);
if (UNKNOWN_760_FILES.length > 0) {
  throw new Error(
    `LIST_760_FILES names files that are no state of VISUAL_STATES: ${UNKNOWN_760_FILES.join(", ")}`
  );
}

// a misspelled name in DIALOG_FILES would fall to the standard contexts, 1280 px included
const UNKNOWN_DIALOG_FILES = DIALOG_FILES.filter(
  (file) => !STATES.some((state) => state.file === file)
);
if (UNKNOWN_DIALOG_FILES.length > 0) {
  throw new Error(
    `DIALOG_FILES names files that are no state of VISUAL_STATES: ${UNKNOWN_DIALOG_FILES.join(", ")}`
  );
}

/**
 * The states that wait for a read that never answers. The line "Demorando mais que o normal…" is born of a 3 s timer
 * (`ui/slow-read-note.tsx`) and the page clock, installed for the motion of the charts, also runs on its own: these are
 * drawn before the 3 s, with the clock paused, and the spec checks it before the capture.
 */
const LOADING_FILES: readonly string[] = [
  "estoque-carregando",
  "historico-carregando",
  "despesas-carregando",
  "resultado-carregando",
  "inicio-carregando",
];

/** Longer than any animation of the app driven by script, which `animations: "disabled"` does not stop. */
const SCRIPTED_MOTION_MS = 5000;

/** The page clock of a loading state moves only by this much per settle: enough for the frames, far from the 3 s. */
const FROZEN_STEP_MS = 48;

/** Stops the page's timers once the loading is on the screen; from then on the clock moves only by `settle`. */
async function freezeClock(page: Page) {
  // `pauseAt` counts from the time the clock was last fixed (the state fixed its own date), so the date is fixed here
  // again, to the one of the spec, and the pause is a few milliseconds after it
  await page.clock.setFixedTime(CLOCK);
  await page.clock.pauseAt(CLOCK.getTime() + FROZEN_STEP_MS);
}

/** The line of the read in progress: "Carregando…" of a list, "Carregando os números…" of the Início, "Carregando o resultado…" of the Resultado. */
const LOADING_STATUS = /^Carregando/;

/** The loading states whose slow line is a bare `SlowReadNote` with no `data-slot`: only its text, absent above, tells it. */
const UNMARKED_SLOW_LINE_FILES: readonly string[] = [
  "inicio-carregando",
  "resultado-carregando",
];

/** Before the capture, the three signs that the screen is still at its skeleton and the slow line has not been born. */
async function expectStillLoading(page: Page, file: string) {
  await expect(
    page.getByText(SLOW_READ_TEXT),
    "a frase de espera apareceu: o relógio passou dos 3 s antes da captura"
  ).toHaveCount(0);
  await expect(
    page.getByRole("status").getByText(LOADING_STATUS).first(),
    "o status Carregando… da leitura"
  ).toBeAttached();
  expect(
    await page.locator('[data-slot="skeleton"]').count(),
    "o esqueleto na tela"
  ).toBeGreaterThan(0);
  const slowLines = await page
    .locator('[data-slot="slow-read-line"], [data-list-slow-read]')
    .allTextContents();
  if (!UNMARKED_SLOW_LINE_FILES.includes(file)) {
    expect(
      slowLines.length,
      "as linhas de espera lenta na tela"
    ).toBeGreaterThan(0);
  }
  expect(
    slowLines.filter((text) => text.trim() !== ""),
    "as linhas de espera lenta vazias"
  ).toEqual([]);
}

/**
 * The loading states whose held read is a request of the page itself: it stays in flight forever, so the network never
 * idles. The others hold their read in the runtime of the lab, which the network idle does not count.
 */
const PAGE_HELD_READ_FILES: readonly string[] = [
  "inicio-carregando",
  "resultado-carregando",
];

const QUIET_SAMPLES = 3;

const pendingRequests = new WeakMap<Page, Set<Request>>();

/** Follows the page's requests from now on, to tell the held reads from the rest. */
function watchRequests(page: Page) {
  const pending = new Set<Request>();
  pendingRequests.set(page, pending);
  page.on("request", (request) => pending.add(request));
  page.on("requestfinished", (request) => pending.delete(request));
  page.on("requestfailed", (request) => pending.delete(request));
}

/** The network idle of a state that holds a read: nothing but the held `/rpc/` reads in flight for a few samples in a row, and at least one of them. */
async function expectOnlyHeldReadsPending(page: Page) {
  const inFlight = () =>
    [...(pendingRequests.get(page) ?? [])].map(
      (request) => new URL(request.url()).pathname
    );
  let quiet = 0;
  await expect
    .poll(
      () => {
        quiet = inFlight().every((path) => path.startsWith("/rpc/"))
          ? quiet + 1
          : 0;
        return quiet >= QUIET_SAMPLES;
      },
      {
        intervals: [100],
        message: "pedidos que não são as leituras seguradas ainda em voo",
      }
    )
    .toBe(true);
  expect(
    inFlight().filter((path) => path.startsWith("/rpc/")).length,
    "a leitura segurada fica em voo: ela não foi respondida"
  ).toBeGreaterThan(0);
}

/** The network idle, the app's fonts, the scripted motion run to its end, and one more frame painted after all. */
async function settle(page: Page, frozen = false) {
  if (pendingRequests.has(page)) {
    await expectOnlyHeldReadsPending(page);
  } else {
    await page.waitForLoadState("networkidle");
  }
  // a family nobody has drawn yet is fetched only on demand, so `fonts.ready` can resolve before the Geist Mono of the
  // figures arrives: ask for the digits of both families first, or the capture shows the fallback face
  await page.evaluate(async () => {
    const digits = "0123456789,.R$%";
    await Promise.all(
      ["Geist Variable", "Geist Mono Variable"].map((family) =>
        document.fonts.load(`16px "${family}"`, digits)
      )
    );
    await document.fonts.ready;
  });
  const twoFrames = () =>
    page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        })
    );
  if (frozen) {
    // the clock is paused: the frames come only from the step the spec gives it, so they are asked for first
    await page.evaluate(() => {
      (window as unknown as { frames: Promise<void> }).frames =
        new Promise<void>((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        });
    });
    await page.clock.runFor(FROZEN_STEP_MS);
    await page.evaluate(
      () => (window as unknown as { frames: Promise<void> }).frames
    );
    return;
  }
  // the line charts morph with `motion` on requestAnimationFrame and ignore `reduce`: the page clock (faked by
  // `clock.install`) runs their frames to the end, so the capture never lands in the middle of one
  await page.clock.runFor(SCRIPTED_MOTION_MS);
  await twoFrames();
}

const POINTER_RELEASED: ReadonlySet<string> = new Set([
  "clientes-lista",
  "pendencias-vazio",
  "produtos-lista",
]);

/** The pointer where the last click of the state left it would paint the row under it as hovered, as if it were selected. */
async function releasePointer(page: Page, file: string) {
  if (POINTER_RELEASED.has(file)) {
    await page.mouse.move(-10, -10);
  }
}

/**
 * On the phone the content of the shell is at least as tall as the window (so the footer does not jump while the screen
 * loads), which would make the page grow with the window and never fit it: the capture takes the page at its own height.
 */
async function dropShellHeightFloor(page: Page) {
  await page.evaluate(() =>
    document.documentElement.style.setProperty("--shell-main-min", "0px")
  );
}

/**
 * The whole page in the window, drawn before the capture: `fullPage` grows the window while it captures, and the
 * charts, which measure their box with a ResizeObserver, could be drawn for the passing size.
 */
async function showWholePage(page: Page, width: number, frozen = false) {
  const pageHeight = () =>
    page.evaluate(() => document.documentElement.scrollHeight);
  await settle(page, frozen);
  // a page as tall as the window (`min-h-dvh` plus a margin) grows with it: grow the window until it stops. The
  // centered top of the entry grows by half of what the window does, so a page taller than the window halves the
  // difference at each pass: ten passes close up to 1000 px of it
  for (let attempt = 0; attempt < 10; attempt += 1) {
    // biome-ignore lint/performance/noAwaitInLoops: each size is measured after the last one is drawn
    const height = await pageHeight();
    if (height === page.viewportSize()?.height) {
      break;
    }
    await page.setViewportSize({ height, width });
    await settle(page, frozen);
  }
  expect(await pageHeight(), "a página inteira cabe na janela").toBe(
    page.viewportSize()?.height
  );
}

/**
 * The CPU of the browser, read from a page of the app (the hints exist only in a secure context). `navigator.platform`
 * says "Linux x86_64" on every Linux (the reduced user agent); the high-entropy hints do not.
 */
async function expectImagePlatform(page: Page) {
  const platform = await page.evaluate(async () => {
    const hints = await (
      navigator as Navigator & {
        userAgentData: {
          getHighEntropyValues: (keys: string[]) => Promise<{
            architecture: string;
            bitness: string;
            platform: string;
          }>;
        };
      }
    ).userAgentData.getHighEntropyValues(["architecture", "bitness"]);
    return `${hints.platform} ${hints.architecture} ${hints.bitness}`;
  });
  expect(platform, "a plataforma da imagem fixa").toBe("Linux x86 64");
}

test.describe.configure({ mode: "parallel" });

test.use({
  deviceScaleFactor: 1,
  locale: "pt-BR",
  reducedMotion: "reduce",
  timezoneId: "America/Sao_Paulo",
});

// A baseline is drawn only by the browser the launcher starts from the image (a remote Chromium of the pinned version;
// its CPU is checked on the app's page, before each capture): a run against any other browser fails before it writes.
test.beforeEach(({ browser }) => {
  expect(
    process.env[VISUAL_WS_ENV],
    "o navegador da imagem fixa (bun run test:visual ou test:visual:update)"
  ).toBeTruthy();
  expect(browser.version(), "o Chromium da imagem fixa").toBe(
    VISUAL_BROWSER_VERSION
  );
});

test("a pasta de baselines tem exatamente as imagens da lista", () => {
  const info = test.info();
  const folder = dirname(info.snapshotPath("x.png"));
  const suffix = `-${info.project.name}-${process.platform}.png`;
  const expected = STATES.flatMap(({ file }) =>
    contextsOf(file).map(
      ({ theme, viewport }) => `${file}-${viewport}-${theme}${suffix}`
    )
  ).sort();
  // a state taken out of the list must take its images with it
  expect(readdirSync(folder).sort()).toEqual(expected);
});

test("as fontes do app carregaram: Geist e Geist Mono, sem fonte do sistema", async ({
  page,
}) => {
  await page.goto("/entrar");
  await page.getByRole("heading", { level: 1 }).first().waitFor();
  await expectImagePlatform(page);
  const fonts = await page.evaluate(async () => {
    const families = ["Geist Variable", "Geist Mono Variable"];
    // a family nobody uses is fetched only on demand: ask for both, from the app's own files
    await Promise.all(
      families.map((family) => document.fonts.load(`16px "${family}"`))
    );
    await document.fonts.ready;
    return families.map((family) => ({
      check: document.fonts.check(`16px "${family}"`),
      family,
      // `check` is also true for a family with no face at all: count the faces loaded from the app
      loaded: [...document.fonts].filter(
        (face) =>
          face.family.replaceAll('"', "") === family && face.status === "loaded"
      ).length,
    }));
  });
  expect(fonts).toEqual([
    { check: true, family: "Geist Variable", loaded: 1 },
    { check: true, family: "Geist Mono Variable", loaded: 1 },
  ]);
  // the body text is drawn with Geist: the computed family starts with it, so no system face stands in
  const bodyFamily = await page.evaluate(
    () => getComputedStyle(document.body).fontFamily
  );
  expect(bodyFamily.startsWith('"Geist Variable"'), bodyFamily).toBe(true);
});

for (const { file, screen } of STATES) {
  for (const context of contextsOf(file)) {
    const { theme, touch, viewport } = context;
    test.describe(`${screen.name} · ${viewport} px · tema ${theme}`, () => {
      test.use({
        colorScheme: COLOR_SCHEME[theme],
        hasTouch: touch,
        isMobile: touch,
        viewport: VIEWPORTS[viewport],
      });

      test("igual à baseline", async ({ page }) => {
        const frozen = LOADING_FILES.includes(file);
        if (PAGE_HELD_READ_FILES.includes(file)) {
          watchRequests(page);
        }
        await page.clock.install({ time: CLOCK });
        await screen.open(page, page.context());
        if (frozen) {
          await freezeClock(page);
        }
        await expectImagePlatform(page);
        await releasePointer(page, file);
        await dropShellHeightFloor(page);
        await showWholePage(page, VIEWPORTS[viewport].width, frozen);
        if (frozen) {
          await expectStillLoading(page, file);
        }
        await expect(page).toHaveScreenshot(
          `${file}-${viewport}-${theme}.png`,
          {
            ...SCREENSHOT,
            mask: MASKS[file]?.(page) ?? [],
          }
        );
      });
    });
  }
}

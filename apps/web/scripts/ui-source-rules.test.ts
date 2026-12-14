import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { SCREENS } from "../e2e-pwa/ui-screens";
import { jsxTagEnd } from "./jsx-tag-end";

/**
 * Source rules of the interface guardrails (items 4 and 5): what the review of the CSS and the classes finds
 * by reading, a test reads. They run on `src/ui`, on `src/styles` and on the source folders of every
 * screen (`sourceDirs` in e2e-pwa/ui-screens.ts); the measured checks (overflow, touch, axe, motion, focus) are in
 * e2e-pwa/ui-guardrails/. Each rule has a control case: `sourceFaults` runs on a text that has the fault.
 *
 * 4. only OKLCH and only tokens: no `#hex`, `rgb(`, `hsl(` and the like; no color keyword nor Tailwind palette
 *    class; an `oklch(…)` literal lives only in the token sheet (`packages/ui/src/theme.css`).
 * 5. motion: the components use the animation they bring (shadcn, Bklit UI); the CSS of an animation lives only in
 *    the sheets of the base; and the sheet of the base zeroes every animation under `prefers-reduced-motion: reduce`.
 *    On the phone (ADR 0103 "Níveis de movimento") only the essential motion runs: every `animate-*`,
 *    `transition*` and `duration-*` class of the `.ts` and `.tsx` of `src/` is under the `motion-full:` variant or
 *    in `ESSENTIAL_MOTION` (the four of the inventory) or `INERT_MOTION` (moves nothing), with its reason.
 */
const web = fileURLToPath(new URL("..", import.meta.url));

/** The one sheet that may write an `oklch(…)` literal: the tokens. */
const TOKEN_SHEET = "../../packages/ui/src/theme.css";

// a `//` comment starts a line or follows a space, so the `//` of a URL inside a string is not one
const COMMENT = /\/\*[\s\S]*?\*\/|(?:^|\s)\/\/[^\n]*/gm;
// `&#8212;` (an entity) and `href="#add-item"` (an anchor) are not colors: a hex needs to stand alone
const NOT_OKLCH =
  /(?<![&\w])#[0-9a-fA-F]{3,8}(?![-\w])|\b(?:rgba?|hsla?|hwb|lab|lch|color)\(/;
// `oklch(from currentColor …)` derives from a token: it is not a literal
const OKLCH_LITERAL = /\boklch\((?!from\b)/;
// the alpha mask of the scroll fade (a vendored sheet) is black by definition, the `#000` of the original: not a color on screen
const MASK_SHEET = "src/styles/shadcn-tailwind.css";
const MASK = /\boklch\(0 0 0\)/g;
// every CSS color name, whole word (`--white` and `white-space` are not colors)
const KEYWORD_COLORS =
  "aliceblue|antiquewhite|aqua|aquamarine|azure|beige|bisque|black|blanchedalmond|blue|blueviolet|brown|burlywood|cadetblue|chartreuse|chocolate|coral|cornflowerblue|cornsilk|crimson|cyan|darkblue|darkcyan|darkgoldenrod|darkgray|darkgreen|darkgrey|darkkhaki|darkmagenta|darkolivegreen|darkorange|darkorchid|darkred|darksalmon|darkseagreen|darkslateblue|darkslategray|darkslategrey|darkturquoise|darkviolet|deeppink|deepskyblue|dimgray|dimgrey|dodgerblue|firebrick|floralwhite|forestgreen|fuchsia|gainsboro|ghostwhite|gold|goldenrod|gray|green|greenyellow|grey|honeydew|hotpink|indianred|indigo|ivory|khaki|lavender|lavenderblush|lawngreen|lemonchiffon|lightblue|lightcoral|lightcyan|lightgoldenrodyellow|lightgray|lightgreen|lightgrey|lightpink|lightsalmon|lightseagreen|lightskyblue|lightslategray|lightslategrey|lightsteelblue|lightyellow|lime|limegreen|linen|magenta|maroon|mediumaquamarine|mediumblue|mediumorchid|mediumpurple|mediumseagreen|mediumslateblue|mediumspringgreen|mediumturquoise|mediumvioletred|midnightblue|mintcream|mistyrose|moccasin|navajowhite|navy|oldlace|olive|olivedrab|orange|orangered|orchid|palegoldenrod|palegreen|paleturquoise|palevioletred|papayawhip|peachpuff|peru|pink|plum|powderblue|purple|rebeccapurple|red|rosybrown|royalblue|saddlebrown|salmon|sandybrown|seagreen|seashell|sienna|silver|skyblue|slateblue|slategray|slategrey|snow|springgreen|steelblue|tan|teal|thistle|tomato|turquoise|violet|wheat|white|whitesmoke|yellow|yellowgreen";
const COLOR_KEYWORD = new RegExp(
  `(?:^|[;{\\s"'])(?:color|background(?:-color)?|border(?:-[a-z]+)?(?:-color)?|outline(?:-color)?|box-shadow|text-shadow|fill|stroke|caret-color|accent-color|text-decoration(?:-color)?)\\s*[:=]\\s*["']?[^;{}"']*(?<![-\\w])(?:${KEYWORD_COLORS})(?![-\\w])`,
  "m"
);
const PALETTE_PREFIX =
  "bg|text|border(?:-[trblxyse])?|ring(?:-offset)?|outline|fill|stroke|from|to|via|divide|shadow|accent|caret|decoration|placeholder|inset-ring|inset-shadow";
const PALETTE_HUE =
  "white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\\d{2,3}";
// `bg-white`, `!bg-white`, `bg-white!`, `hover:bg-white/50`, `bg-white/[0.5]`
const PALETTE = new RegExp(
  `(?:^|[\\s"'\`:!])(?:${PALETTE_PREFIX})-(?:${PALETTE_HUE})(?:/(?:\\d+|\\[[^\\]]*\\]))?!?(?=[\\s"'\`]|$)`,
  "m"
);
const SOURCE_FILE = /\.(?:css|tsx?)$/;
const TEST_FILE = /\.test\.tsx?$/;
// the sheets that may define animations: the tokens and the vendored shadcn sheet; the others use the utilities of tw-animate-css
const ANIMATION_SHEETS = [TOKEN_SHEET, MASK_SHEET];
const OWN_ANIMATION = /@keyframes\b|\banimation(?:-name)?\s*:/;

const withoutComments = (text: string) => text.replace(COMMENT, "");

/**
 * The motion that stays on the phone (`data-motion="essential"`), the four essentials of the inventory
 * (the fifth, the row of pills scrolling to the pill, left when the row began to wrap): the file, what in it makes the motion (`source`, a class or a piece of code) and why. A motion class listed
 * here is allowed off `motion-full:`; anything else that animates is written `motion-full:…` and runs only at the
 * `full` level, and a new animation fails here until someone decides whether it is essential.
 */
export const ESSENTIAL_MOTION: readonly {
  file: string;
  source: string;
  why: string;
}[] = [
  {
    file: "src/ui/button.tsx",
    source: "active:not-aria-[haspopup]:scale-[0.98]",
    why: "o estado pressionado (escala 0,98, na hora) é o único retorno do toque antes da resposta",
  },
  {
    file: "src/ui/skeleton.tsx",
    source: "animate-pulse",
    why: "nas listas carregando o texto é sr-only: o pulso é o único sinal visível de que a tela espera",
  },
  {
    file: "src/ui/toast.tsx",
    source: "swipeDirection",
    why: "o arraste para dispensar segue o dedo (transform em linha do Base UI enquanto arrasta); sem ele o toast salta",
  },
  {
    file: "src/ui/charts/area-chart.tsx",
    source: "<ChartTooltip",
    why: "o tooltip acompanha o dedo, que é o uso do gráfico no celular; abaixo do full ele salta de ponto em ponto (damping 0)",
  },
];

/**
 * Motion classes that move nothing, so neither essential nor dispensable: the file, the class and why. Only in code
 * that is not ours (the Bklit registry, kept as distributed).
 */
const INERT_MOTION: readonly { file: string; token: string; why: string }[] = [
  {
    file: "src/ui/bklit/charts/tooltip/tooltip-content.tsx",
    token: "transition-opacity",
    why: "a opacidade do bloco de baixo do tooltip do Bklit nunca muda; e, abaixo do full, theme.css zera as transições dentro do gráfico",
  },
  {
    file: "src/ui/bklit/charts/tooltip/tooltip-content.tsx",
    token: "duration-200",
    why: "a duração da transição de cima",
  },
];

/** Smooth scrolling would animate the essential scroll of the row of pills (and any other): the default `auto` only. */
const SMOOTH_SCROLL = /behavior:\s*["']smooth["']|\bscroll-smooth\b/;

/** An `animate-*`, `transition*` or `duration-*` utility that moves something (`animate-none`, `transition-none` stop it). */
const MOTION_UTILITY =
  /^(?:animate-(?!none$)|transition(?:$|-(?!none$))|duration-)/;
/** A string of a source, where the classes are: between double quotes, single quotes or backticks. */
const STRING = /"([^"\n]*)"|'([^'\n]*)'|`([^`]*)`/g;
const SPACES = /\s+/;
const TS_OR_TSX = /\.tsx?$/;
const TSX = /\.tsx$/;
const DOLLAR = "$";

/** The words of the strings of a source: the classes, among other words. */
const classTokens = (text: string) =>
  [...withoutComments(text).matchAll(STRING)].flatMap((match) =>
    (match[1] ?? match[2] ?? match[3] ?? "").split(SPACES).filter(Boolean)
  );

/** The motion classes of a source that run on the phone without being listed as essential. */
export function phoneMotionFaults(path: string, text: string): string[] {
  if (!TS_OR_TSX.test(path)) {
    return [];
  }
  const faults = new Set<string>();
  for (const token of classTokens(text)) {
    // the utility is what follows the last variant (`data-open:animate-in` → `animate-in`); a `:` inside brackets is
    // part of an arbitrary value, not a variant
    const variants = token.replace(/\[[^\]]*\]/g, (part) =>
      part.replaceAll(":", "_")
    );
    const utility = variants.slice(variants.lastIndexOf(":") + 1);
    if (!MOTION_UTILITY.test(utility.replace(/^!|!$/g, ""))) {
      continue;
    }
    if (variants.split(":").includes("motion-full")) {
      continue;
    }
    const listed = (entry: { file: string; token?: string; source?: string }) =>
      entry.file === path && (entry.token ?? entry.source) === token;
    if (ESSENTIAL_MOTION.some(listed) || INERT_MOTION.some(listed)) {
      continue;
    }
    faults.add(
      `movimento no celular sem motion-full: nem ESSENTIAL_MOTION: ${token}`
    );
  }
  return [...faults];
}

/** The faults of items 4 and 5 that a file's text has; the path says whether it is the token sheet. */
export function sourceFaults(path: string, text: string) {
  const code = withoutComments(text);
  const faults: string[] = [];
  if (NOT_OKLCH.test(code)) {
    faults.push("cor fora do OKLCH (#hex, rgb(, hsl(…)");
  }
  const withoutMask = path === MASK_SHEET ? code.replace(MASK, "") : code;
  if (path !== TOKEN_SHEET && OKLCH_LITERAL.test(withoutMask)) {
    faults.push("literal oklch(…) fora do arquivo de tokens");
  }
  if (COLOR_KEYWORD.test(code)) {
    faults.push("cor por nome (white, red…) em vez de token");
  }
  if (PALETTE.test(code)) {
    faults.push(
      "classe da paleta do Tailwind (bg-white, text-red-500…) em vez de token"
    );
  }
  if (
    path.endsWith(".css") &&
    !ANIMATION_SHEETS.includes(path) &&
    OWN_ANIMATION.test(code)
  ) {
    faults.push(
      "animação própria em CSS novo (@keyframes ou animation): use as utilidades do tw-animate-css"
    );
  }
  return faults;
}

const sourcesUnder = (dir: string): string[] => {
  const root = join(web, dir);
  if (!existsSync(root)) {
    return [];
  }
  if (statSync(root).isFile()) {
    return [dir];
  }
  const entries = readdirSync(root, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name, "en")
  );
  return entries.flatMap((entry) => {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) {
      return sourcesUnder(path);
    }
    return SOURCE_FILE.test(entry.name) && !TEST_FILE.test(entry.name)
      ? [path]
      : [];
  });
};

const SCOPE = [
  ...new Set([
    ...sourcesUnder("src/ui"),
    ...sourcesUnder("src/styles"),
    TOKEN_SHEET,
    ...SCREENS.flatMap((screen) => screen.sourceDirs.flatMap(sourcesUnder)),
  ]),
];

const read = (path: string) => readFileSync(join(web, path), "utf8");

/** The focus ring is read in every source of the app, `.ts` included (the layout of the form dialog is one). */
const FOCUS_SCOPE = sourcesUnder("src").filter((path) => TS_OR_TSX.test(path));

/** The motion of the phone is read in every component of the app, not only in the folders of the measured screens. */
const MOTION_SCOPE = sourcesUnder("src").filter((path) =>
  path.endsWith(".tsx")
);

/**
 * Dinheiro (DESIGN.md "Dinheiro"): every amount in reais is written by `Money`, whose sizes are the four `text-value-*`.
 * The files that write amounts have no size in rem or px (`text-[1.75rem]`), and no class string that sets a free
 * `text-[…]` size beside `tabular-nums`; the "R$" and the cents are a fraction of the number (`text-[0.56em]`,
 * `text-[0.72em]`) and that fraction lives only in `ui/money.tsx`, apart from the strings listed here.
 */
const MONEY_FILES = [
  "src/ui/money.tsx",
  "src/ui/hidden-values.tsx",
  "src/ui/kpi-card.tsx",
  "src/home/home-kpi-cards.tsx",
  "src/dashboard/result-cards.tsx",
] as const;
const MONEY_COMPONENT = "src/ui/money.tsx";
const ABSOLUTE_TEXT_SIZE = /(?:^|:)text-\[[\d.]+(?:rem|px)\]$/;
const FREE_TEXT_SIZE = /(?:^|:)text-\[/;
const MONEY_FRACTION = /(?:^|:)text-\[0\.(?:56|72)em\]$/;

const MONEY_FRACTION_ELSEWHERE: readonly {
  file: string;
  strings: number;
  why: string;
}[] = [
  {
    file: "src/ui/kpi-card.tsx",
    strings: 1,
    why: "o sufixo % da Margem (HeroPercent) usa a mesma fração do R$ na caixa do valor do cartão",
  },
];

const MONEY_ABSOLUTE_SIZE_ELSEWHERE: readonly {
  file: string;
  strings: number;
  why: string;
}[] = [];

const stringsOf = (text: string) =>
  [...withoutComments(text).matchAll(STRING)].map(
    (match) => match[1] ?? match[2] ?? match[3] ?? ""
  );

export function moneyFontFaults(path: string, text: string): string[] {
  if (!TS_OR_TSX.test(path)) {
    return [];
  }
  const faults: string[] = [];
  const values = stringsOf(text).map((value) =>
    value.split(SPACES).filter(Boolean)
  );
  if ((MONEY_FILES as readonly string[]).includes(path)) {
    const absolute = values.filter((tokens) =>
      tokens.some((token) => ABSOLUTE_TEXT_SIZE.test(token))
    ).length;
    const allowed =
      MONEY_ABSOLUTE_SIZE_ELSEWHERE.find((entry) => entry.file === path)
        ?.strings ?? 0;
    if (absolute !== allowed) {
      faults.push(
        `${absolute} texto(s) com tamanho em rem ou px em dinheiro, e a lista diz ${allowed}`
      );
    }
    for (const tokens of values) {
      if (
        tokens.includes("tabular-nums") &&
        tokens.some((token) => FREE_TEXT_SIZE.test(token))
      ) {
        faults.push("text-[…] livre junto de tabular-nums em dinheiro");
      }
    }
  }
  if (path !== MONEY_COMPONENT) {
    const fractions = values
      .flat()
      .filter((token) => MONEY_FRACTION.test(token)).length;
    const listed =
      MONEY_FRACTION_ELSEWHERE.find((entry) => entry.file === path)?.strings ??
      0;
    if (fractions !== listed) {
      faults.push(
        `${fractions} fração(ões) do R$ ou dos centavos fora de ui/money.tsx, e a lista diz ${listed}`
      );
    }
  }
  return faults;
}

/**
 * The lists (DESIGN.md "Dinheiro"): the amount is written by `Money` or `MoneyText`, which decide the "R$" and the
 * mask, so these files have no "R$" of their own in a string or in JSX text. The list is of files that exist (a file
 * that was renamed or deleted makes the test fail); a list screen that migrates to `Money` enters it in the same change.
 */
const MONEY_LIST_FILES = [
  "src/catalog/screen-parts.tsx",
  "src/expenses/expense-list.tsx",
  "src/inventory/inventory-page.tsx",
  "src/sales/confirmed-sale-parts.tsx",
  "src/sales/sale-confirmed-panel.tsx",
  "src/sales/sale-history-list.tsx",
  "src/sales/offline-sale-panels.tsx",
  "src/sales/sale-receipt.tsx",
  "src/sales/sale-summary-panel.tsx",
] as const;
const HAND_TYPED_REAIS = /R\$/;

export function handTypedReaisFaults(path: string, text: string): string[] {
  if (!(MONEY_LIST_FILES as readonly string[]).includes(path)) {
    return [];
  }
  return HAND_TYPED_REAIS.test(withoutComments(text))
    ? [
        '"R$" escrito à mão: o valor em reais passa pelo Money ou pelo MoneyText',
      ]
    : [];
}

const TYPED_HYPHEN_REAIS = /-R\$/;

export function typedHyphenReaisFaults(path: string, text: string): string[] {
  if (!TS_OR_TSX.test(path)) {
    return [];
  }
  return TYPED_HYPHEN_REAIS.test(withoutComments(text))
    ? [
        'hífen antes do "R$" digitado à mão: use formatBrlAmount (ou formatBrlCents); negativo sai com "−" (U+2212), nunca com hífen (texto fixo de exemplo: escreva "−R$")',
      ]
    : [];
}

/**
 * Number in mono (DESIGN.md "Tipografia"): `tabular-nums` and `font-mono` are what make a number mono and aligned, and
 * they live in three places only: `ui/money.tsx` (every amount in reais), `ui/figure.tsx` (every other number that is read
 * as a quantity) and the text of the charts (`ui/charts/`, and `ui/bklit/charts/`, whose axis and tooltip they style).
 * A screen writes a number through `Money` or `Figure`, never with the class. Today's files that still have the class
 * are listed with how many tokens and why; the list is exact and can only shrink: a file that left it, or one that has
 * a token more, fails the test, so each slice that moves a screen onto the components takes its file out of the list.
 */
const NUMBER_FONT_COMPONENTS = ["src/ui/money.tsx", "src/ui/figure.tsx"];
const NUMBER_FONT_FOLDERS = ["src/ui/charts/", "src/ui/bklit/charts/"];
const NUMBER_FONT_TOKEN =
  /(?:^|:)!?(?:tabular-nums|font-mono)!?$|font-variant-numeric|(?:^|:)!?font-[([][^\s]*mono|(?:^|:)!?\[font-family:[^\s\]]*mono/i;
const NUMBER_FONT_INLINE = /fontFamily\s*:[^}]*(?:--font-mono|Geist\s*Mono)/g;

const SLICE_REASON =
  "ainda não passou por Money ou Figure: sai da lista na fatia da tela";
const SAMPLE_REASON =
  "amostras da galeria: o visor do cartão de KPI, o valor lg em Geist e a prova das três fontes";
const DATE_REASON =
  "data ou hora fica em Geist (regra do DESIGN.md); o tabular-nums só alinha os algarismos";
const IDENTIFIER_REASON =
  "identificador em Geist Mono por regra do DESIGN.md, não é quantidade";

const NUMBER_FONT_ELSEWHERE: readonly {
  file: string;
  tokens: number;
  why: string;
}[] = [
  {
    file: "src/app-shell/not-found-page.tsx",
    tokens: 1,
    why: IDENTIFIER_REASON,
  },
  { file: "src/expenses/month-picker.tsx", tokens: 1, why: DATE_REASON },
  {
    file: "src/inventory/inventory-page.tsx",
    tokens: 1,
    why: IDENTIFIER_REASON,
  },
  {
    file: "src/offline/attention-panel.tsx",
    tokens: 1,
    why: IDENTIFIER_REASON,
  },
  { file: "src/sales/confirmed-sale-parts.tsx", tokens: 5, why: SLICE_REASON },
  { file: "src/sales/offline-sale-panels.tsx", tokens: 2, why: SLICE_REASON },
  { file: "src/sales/sale-customer-panel.tsx", tokens: 1, why: DATE_REASON },
  { file: "src/sales/sale-history-list.tsx", tokens: 1, why: DATE_REASON },
  { file: "src/sales/sale-receipt.tsx", tokens: 2, why: SLICE_REASON },
  { file: "src/sales/sale-summary-panel.tsx", tokens: 2, why: SLICE_REASON },
  { file: "src/sales/sale-timeline.tsx", tokens: 1, why: DATE_REASON },
  {
    file: "src/subscription/subscription-parts.tsx",
    tokens: 1,
    why: SLICE_REASON,
  },
  { file: "src/ui-gallery/ui-gallery.tsx", tokens: 4, why: SAMPLE_REASON },
  { file: "src/ui/calendar.tsx", tokens: 1, why: DATE_REASON },
  { file: "src/ui/date-picker.tsx", tokens: 1, why: DATE_REASON },
  { file: "src/ui/date-range-picker.tsx", tokens: 1, why: DATE_REASON },
  { file: "src/ui/kpi-card.tsx", tokens: 7, why: SLICE_REASON },
  { file: "src/ui/list-total-footer.tsx", tokens: 1, why: SLICE_REASON },
];

const isNumberFontHome = (path: string) =>
  NUMBER_FONT_COMPONENTS.includes(path) ||
  NUMBER_FONT_FOLDERS.some((folder) => path.startsWith(folder));

const numberFontTokens = (text: string) =>
  classTokens(text).filter((token) => NUMBER_FONT_TOKEN.test(token)).length +
  (withoutComments(text).match(NUMBER_FONT_INLINE)?.length ?? 0);

export function numberFontFaults(path: string, text: string): string[] {
  if (!TS_OR_TSX.test(path) || isNumberFontHome(path)) {
    return [];
  }
  const found = numberFontTokens(text);
  const listed =
    NUMBER_FONT_ELSEWHERE.find((entry) => entry.file === path)?.tokens ?? 0;
  return found === listed
    ? []
    : [
        `${found} tabular-nums ou font-mono fora de ui/money.tsx, ui/figure.tsx e ui/charts, e a lista diz ${listed}: o número passa por Money ou Figure`,
      ];
}

const PAGE_ACTION_WIDTH =
  /(?:^|:)(?:max-sm:w-full|(?:min-)?sm:w-(?:fit|auto))$/;

const PAGE_ACTION_ALLOWED: readonly {
  file: string;
  tokens: number;
  why: string;
}[] = [
  {
    file: "src/expenses/month-picker.tsx",
    tokens: 1,
    why: "controle de campo (seletor de mês), não é ação de página",
  },
  {
    file: "src/ui/date-picker.tsx",
    tokens: 1,
    why: "controle de campo (seletor de data), não é ação de página",
  },
  {
    file: "src/ui/date-range-picker.tsx",
    tokens: 1,
    why: "controle de campo (seletor de período), não é ação de página",
  },
];

const pageActionWidthTokens = (path: string, text: string) =>
  TSX.test(path)
    ? classTokens(text).filter((token) =>
        PAGE_ACTION_WIDTH.test(token.replaceAll("!", ""))
      )
    : [];

export function pageActionWidthFaults(
  path: string,
  text: string,
  allowed: readonly { file: string; tokens: number }[] = PAGE_ACTION_ALLOWED
): string[] {
  const tokens = pageActionWidthTokens(path, text);
  const listed = allowed.find((entry) => entry.file === path)?.tokens ?? 0;
  return tokens.length === listed
    ? []
    : [
        `${tokens.length} classe(s) de largura de botão em sm (${[...new Set(tokens)].join(", ")}) e a lista diz ${listed}: ação da página: use \`max-md:w-full\` (DESIGN.md, Responsividade e toque)`,
      ];
}

/** An amount written by `{formatBrlAmount(…)}` as the child of an element, alone or after `?`, `&&`, `||`, `??` or `String(`, or as `children=`, skips the mask of `Money`; a template (`${…}`) is text that `MoneyText` masks only when it is a prop (`text={`…`}`) or a variable, not when it is itself the child; a prop of a component (`text={…}`) reaches the mask. Only `.tsx` files are read: a model that returns text is not JSX. */
const BRL_IN_JSX =
  /(?<![=$])\{\s*(?:String\()?formatBrlAmount\(|(?<![=$])\{(?!\s*(?:const|let|return|\w+:))[^{};]*?(?:\?|&&|\|\|)[^{};]*?formatBrlAmount\(|children=\{\s*formatBrlAmount\(|(?<![=$])\{\s*`[^`]*\$\{\s*formatBrlAmount\(/;

export function brlInJsxFaults(path: string, text: string): string[] {
  if (!TSX.test(path)) {
    return [];
  }
  return BRL_IN_JSX.test(withoutComments(text))
    ? [
        "formatBrlAmount escrito direto no JSX: o valor em reais passa pelo Money ou pelo MoneyText",
      ]
    : [];
}

/**
 * Focus (DESIGN.md "Acessibilidade"): `outline-none` takes the browser's focus ring away, so the class string that
 * has it also carries the ring of its own (`focus-visible:…`, `focus:…`, `has-[…:focus-visible]…`), or the element is a
 * programmatic target that uses the `focus-ring` utility instead. Where the ring is somewhere else, the string is here
 * with the file, how many strings and why. The list is exact: a string that left it makes the test fail, and so does a
 * new one.
 */
const FOCUS_ELSEWHERE: readonly {
  file: string;
  strings: number;
  why: string;
}[] = [
  {
    file: "src/app-shell/state-panel.tsx",
    strings: 1,
    why: "o título do painel só recebe o foco por script (tabIndex -1), para o leitor de tela anunciar o painel que tomou o lugar da página: não é controle e não entra na ordem do Tab, e um anel em volta do título (ou do bloco) seria, no escuro, a coisa mais clara da tela",
  },
  {
    file: "src/ui/dialog-layout.ts",
    strings: 2,
    why: "a folha do formulário e o popup do diálogo pequeno só recebem o foco se não houver nada focável; abrem no primeiro campo ou controle, que tem o anel dele (o × e os botões têm focus-ring)",
  },
  {
    file: "src/ui/dropdown-menu.tsx",
    strings: 2,
    why: "o posicionador e o popup do menu não são o foco: quem tem o foco é o item, com focus:bg-accent",
  },
  {
    file: "src/ui/input-group.tsx",
    strings: 2,
    why: "o campo dentro do grupo: o anel (borda --ring e halo) é do grupo, via has-[…:focus-visible] (desenho v5.1)",
  },
  {
    file: "src/ui/popover.tsx",
    strings: 1,
    why: "o popup do popover não é o foco: o foco abre no primeiro controle de dentro, que tem o anel dele",
  },
  {
    file: "src/sign-in/entry-ui.tsx",
    strings: 1,
    why: "o aviso de erro recebe o foco por programa, para o leitor de tela, e já tem borda: um anel em volta do bloco inteiro seria moldura dupla",
  },
];

const SOURCE_STRING = /"([^"\n]*)"|'([^'\n]*)'|`([^`]*)`/g;
/** The utilities that take the outline away (`outline-hidden` keeps a transparent one for forced colors and draws nothing). */
const NO_OUTLINE = new Set([
  "outline-none",
  "outline-hidden",
  "outline-0",
  "outline-transparent",
]);
const NO_OUTLINE_ARBITRARY = /^\[outline:(?:none|0)/;
const BALANCED_TITLES =
  /h1,[\s\S]*h6,\s*\.text-title,\s*\.text-section\s*\{\s*text-wrap:\s*balance;/;
const IMPORTANT = /^!|!$/g;
const FOCUS_VARIANT = /^(?:focus|focus-visible|focus-within)$/;
const HAS_FOCUS_VARIANT = /^(?:group-|peer-)?has-\[.*:focus/;
// what draws something the eye sees: a ring, an outline, a border, a background or a shadow (not `ring-0`)
const VISIBLE_UTILITY = /^(?:ring|outline|border|bg|shadow)(?:-|$)/;

/** A class split into its variants and its utility; a `:` inside brackets belongs to an arbitrary value or selector. */
function splitClass(word: string) {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const char of word) {
    if (char === "[") {
      depth += 1;
    } else if (char === "]") {
      depth -= 1;
    }
    if (char === ":" && depth === 0) {
      parts.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  return { utility: current.replace(IMPORTANT, ""), variants: parts };
}

const removesOutline = (word: string) =>
  NO_OUTLINE.has(splitClass(word).utility) || NO_OUTLINE_ARBITRARY.test(word);

/** `focus-ring`, or a focus variant of something visible: `focus-visible:ring-3`, `focus:bg-accent`, `has-[:focus-visible]:border-ring`. */
const drawsFocus = (word: string) => {
  const { utility, variants } = splitClass(word);
  if (utility === "focus-ring") {
    return true;
  }
  return (
    VISIBLE_UTILITY.test(utility) &&
    !NO_OUTLINE.has(utility) &&
    utility !== "ring-0" &&
    variants.some(
      (variant) =>
        FOCUS_VARIANT.test(variant) || HAS_FOCUS_VARIANT.test(variant)
    )
  );
};

/** The class strings of a source that take the outline away without a ring of their own. */
export function outlineStrings(path: string, text: string): string[] {
  if (!TS_OR_TSX.test(path)) {
    return [];
  }
  return [...withoutComments(text).matchAll(SOURCE_STRING)].flatMap((match) => {
    const words = (match[1] ?? match[2] ?? match[3] ?? "")
      .split(SPACES)
      .filter(Boolean);
    return words.some(removesOutline) && !words.some(drawsFocus)
      ? [words.join(" ")]
      : [];
  });
}

/** What is wrong between a file's strings without a ring and what the list says about it (nothing, when they agree). */
export function focusListFaults(
  path: string,
  text: string,
  list: readonly { file: string; strings: number }[]
): string[] {
  const found = outlineStrings(path, text).length;
  const listed = list.find((entry) => entry.file === path)?.strings ?? 0;
  return found === listed
    ? []
    : [`${found} string(s) sem anel de foco, e a lista diz ${listed}`];
}

/**
 * O número principal do cartão de KPI não rola dígitos (DESIGN.md "Movimento"): reprova o pacote de contador, o
 * `<NumberFlow`, as opções de rolagem, o `AnimatedFigure` fora da lista fechada e a entrada fora de `motion-full:`.
 */
export const FIGURE_COMPONENT = "src/ui/animated-figure.tsx";
export const FIGURE_USERS = [
  "src/ui-gallery/ui-gallery.tsx",
  "src/ui/kpi-card.tsx",
] as const;
const ROLLING_DIGITS =
  /@number-flow\/|\bnumber-flow\b|<NumberFlow\b|\bNumberFlow\b|\bspinTiming\b|\btransformTiming\b|\bopacityTiming\b|figure-counter|data-figure-counting|data-animated-figure/;
const FIGURE_USE = /<AnimatedFigure\b/;
const DYNAMIC_IMPORT = /\bimport\s*\(/;
const COUNTER_PACKAGE_NAME = /number-flow/;
const FIGURE_ENTRANCE = /\bENTRANCE\s*=\s*\n?\s*"([^"]*)"/;

export function figureFaults(path: string, text: string): string[] {
  const code = withoutComments(text);
  const faults: string[] = [];
  if (ROLLING_DIGITS.test(code)) {
    faults.push(
      "rolagem de dígitos (NumberFlow, contador, spinTiming) nos cartões: o valor muda com um fade, inteiro"
    );
  }
  if (
    FIGURE_USE.test(code) &&
    !(FIGURE_USERS as readonly string[]).includes(path)
  ) {
    faults.push("usa o AnimatedFigure fora da lista fechada dos cartões");
  }
  if (path === FIGURE_COMPONENT) {
    const entrance = FIGURE_ENTRANCE.exec(code)?.[1]?.split(SPACES) ?? [];
    if (entrance.length === 0) {
      faults.push("o AnimatedFigure não tem a entrada (ENTRANCE)");
    }
    if (entrance.some((token) => !token.startsWith("motion-full:"))) {
      faults.push("a entrada do AnimatedFigure anima fora de motion-full:");
    }
    if (DYNAMIC_IMPORT.test(code)) {
      faults.push("o AnimatedFigure carrega código por import(): é só CSS");
    }
  }
  return faults;
}

const FIGURE_SCOPE = sourcesUnder("src").filter((path) => TS_OR_TSX.test(path));

describe("o número principal dos cartões entra com um fade, sem rolar dígitos (AC-8.1)", () => {
  it("a lista fechada e o componente existem, cada usuário da lista usa o componente e o contador antigo não existe mais", () => {
    expect(FIGURE_USERS).toEqual([...FIGURE_USERS].sort());
    for (const user of FIGURE_USERS) {
      expect(read(user), user).toMatch(FIGURE_USE);
    }
    expect(FIGURE_SCOPE).toContain(FIGURE_COMPONENT);
    expect(existsSync(join(web, "src/ui/figure-counter.tsx"))).toBe(false);
    expect(read(FIGURE_COMPONENT)).toMatch(FIGURE_ENTRANCE);
  });

  it("nenhum pacote de contador de dígitos entra no package.json do app", () => {
    const manifest = JSON.parse(read("package.json")) as Record<
      string,
      Record<string, string> | undefined
    >;
    const declared = ["dependencies", "devDependencies", "optionalDependencies"]
      .flatMap((group) => Object.keys(manifest[group] ?? {}))
      .filter((name) => COUNTER_PACKAGE_NAME.test(name));
    expect(declared).toEqual([]);
  });

  it.each(FIGURE_SCOPE)(
    "%s: sem rolagem de dígitos, sem uso fora da lista",
    (path) => {
      expect(figureFaults(path, read(path))).toEqual([]);
    }
  );

  it("reprova a rolagem de dígitos de volta e o AnimatedFigure fora da lista (controle plantado)", () => {
    const pkg = 'import NumberFlow from "@number-flow/react";';
    const use = "const a = <AnimatedFigure text={x}>{x}</AnimatedFigure>;";
    expect(figureFaults("src/ui/money.tsx", pkg)).toHaveLength(1);
    expect(figureFaults("src/ui/kpi-card.tsx", pkg)).toHaveLength(1);
    expect(
      figureFaults("src/ui/kpi-card.tsx", "<NumberFlow value={1} />")
    ).toHaveLength(1);
    expect(
      figureFaults("src/ui/kpi-card.tsx", "const o = { spinTiming: t };")
    ).toHaveLength(1);
    expect(
      figureFaults("src/home/home-kpi-cards.tsx", 'import("./figure-counter")')
    ).toHaveLength(1);
    for (const burla of [
      "const o = { transformTiming: t };",
      "const o = { opacityTiming: t };",
      'const a = <b data-figure-counting="" />;',
      'const a = <b data-animated-figure="" />;',
      "import n from 'number-flow';",
    ]) {
      expect(figureFaults("src/ui/kpi-card.tsx", burla), burla).toHaveLength(1);
    }
    expect(figureFaults("src/dashboard/result-chart.tsx", use)).toHaveLength(1);
    expect(figureFaults("src/home/home-goal.tsx", use)).toHaveLength(1);
    expect(figureFaults("src/ui/kpi-card.tsx", use)).toEqual([]);
    // a comment that names the package is not an import
    expect(figureFaults("src/ui/money.tsx", "// @number-flow/react")).toEqual(
      []
    );
  });

  it("reprova a entrada fora de motion-full:, sem entrada, ou com código carregado por import() (controle plantado)", () => {
    const good =
      'export const ENTRANCE = "motion-full:animate-in motion-full:fade-in-0";';
    expect(figureFaults(FIGURE_COMPONENT, good)).toEqual([]);
    expect(
      figureFaults(
        FIGURE_COMPONENT,
        'export const ENTRANCE = "animate-in motion-full:fade-in-0";'
      )
    ).toHaveLength(1);
    expect(figureFaults(FIGURE_COMPONENT, "const a = 1;")).toHaveLength(1);
    expect(
      figureFaults(FIGURE_COMPONENT, `${good} const m = import("./x");`)
    ).toHaveLength(1);
  });
});

describe("regras de fonte da interface (t180, itens 4 e 5)", () => {
  it("cobre a base, os estilos e as pastas das telas", () => {
    expect(SCOPE).toEqual(
      expect.arrayContaining([
        "src/ui/button.tsx",
        "src/ui/dialog.tsx",
        "../../packages/ui/src/theme.css",
        "src/ui-gallery/ui-gallery.tsx",
      ])
    );
    for (const screen of SCREENS) {
      expect(screen.sourceDirs.length, screen.name).toBeGreaterThan(0);
      for (const dir of screen.sourceDirs) {
        expect(existsSync(join(web, dir)), dir).toBe(true);
      }
    }
  });

  it.each(SCOPE)("%s: só OKLCH, só tokens", (path) => {
    expect(sourceFaults(path, read(path))).toEqual([]);
  });

  it.each(MOTION_SCOPE)(
    "%s: no celular só anima o essencial (motion-full: ou ESSENTIAL_MOTION)",
    (path) => {
      expect(phoneMotionFaults(path, read(path))).toEqual([]);
    }
  );

  it("as quatro essenciais do inventário ainda estão nos arquivos delas, e as classes que não movem nada também (uma lista velha deixaria passar outra coisa)", () => {
    expect(ESSENTIAL_MOTION).toHaveLength(4);
    for (const entry of ESSENTIAL_MOTION) {
      expect(MOTION_SCOPE, entry.file).toContain(entry.file);
      expect(
        withoutComments(read(entry.file)),
        `${entry.file}: ${entry.source}`
      ).toContain(entry.source);
    }
    for (const entry of INERT_MOTION) {
      expect(
        classTokens(read(entry.file)),
        `${entry.file}: ${entry.token}`
      ).toContain(entry.token);
    }
  });

  it.each(MOTION_SCOPE)(
    "%s: nenhuma rolagem suave (a rolagem que sobra é instantânea)",
    (path) => {
      expect(withoutComments(read(path))).not.toMatch(SMOOTH_SCROLL);
    }
  );

  it.each(FOCUS_SCOPE)(
    "%s: tirar o contorno só com o anel de foco junto (ou na lista exata)",
    (path) => {
      expect(focusListFaults(path, read(path), FOCUS_ELSEWHERE)).toEqual([]);
    }
  );

  it.each(FOCUS_SCOPE)(
    "%s: dinheiro só pelo Money, nos tamanhos da escala",
    (path) => {
      expect(moneyFontFaults(path, read(path))).toEqual([]);
    }
  );

  it.each(MONEY_LIST_FILES)(
    "%s: nenhum R$ escrito à mão, o valor passa pelo Money",
    (path) => {
      expect(existsSync(join(web, path)), path).toBe(true);
      expect(handTypedReaisFaults(path, read(path))).toEqual([]);
    }
  );

  it.each(FOCUS_SCOPE)(
    "%s: tabular-nums e font-mono só em Money, Figure e nos gráficos (ou na lista exata)",
    (path) => {
      expect(numberFontFaults(path, read(path))).toEqual([]);
    }
  );

  it.each(FOCUS_SCOPE)(
    "%s: nenhum formatBrlAmount escrito direto no JSX",
    (path) => {
      expect(brlInJsxFaults(path, read(path))).toEqual([]);
    }
  );

  it.each(FOCUS_SCOPE)(
    "%s: nenhum valor negativo com hífen digitado antes do R$",
    (path) => {
      expect(typedHyphenReaisFaults(path, read(path))).toEqual([]);
    }
  );

  it.each(MOTION_SCOPE)(
    "%s: o botão de ação da página não usa max-sm:w-full, sm:w-fit nem sm:w-auto",
    (path) => {
      expect(pageActionWidthFaults(path, read(path))).toEqual([]);
    }
  );

  it("a lista de largura de botão está em ordem, sem repetição, com o motivo escrito e cada arquivo dela ainda tem exatamente o que ela conta (uma lista velha deixaria passar outra coisa)", () => {
    const files = PAGE_ACTION_ALLOWED.map((entry) => entry.file);
    expect(files).toEqual([...files].sort());
    expect(new Set(files).size).toBe(files.length);
    for (const entry of PAGE_ACTION_ALLOWED) {
      expect(entry.why.length, entry.file).toBeGreaterThan(20);
      expect(MOTION_SCOPE, entry.file).toContain(entry.file);
      expect(
        pageActionWidthTokens(entry.file, read(entry.file)),
        entry.file
      ).toHaveLength(entry.tokens);
    }
  });

  it("a lista do número em mono está em ordem, cada arquivo dela existe e ainda tem o que ela conta, com o motivo escrito (uma lista velha deixaria passar outra coisa)", () => {
    const files = NUMBER_FONT_ELSEWHERE.map((entry) => entry.file);
    expect(files).toEqual([...files].sort((a, b) => a.localeCompare(b, "en")));
    expect(new Set(files).size).toBe(files.length);
    for (const entry of NUMBER_FONT_ELSEWHERE) {
      expect(FOCUS_SCOPE, entry.file).toContain(entry.file);
      expect(isNumberFontHome(entry.file), entry.file).toBe(false);
      expect(numberFontTokens(read(entry.file)), entry.file).toBe(entry.tokens);
      expect(entry.tokens, entry.file).toBeGreaterThan(0);
      expect(entry.why.length, entry.file).toBeGreaterThan(20);
    }
    for (const home of NUMBER_FONT_COMPONENTS) {
      expect(existsSync(join(web, home)), home).toBe(true);
    }
    for (const folder of NUMBER_FONT_FOLDERS) {
      expect(
        FOCUS_SCOPE.some((path) => path.startsWith(folder)),
        folder
      ).toBe(true);
    }
  });

  it("os arquivos de dinheiro e a lista da fração ainda existem (uma lista velha deixaria passar outra coisa)", () => {
    for (const path of [
      ...MONEY_FILES,
      ...MONEY_FRACTION_ELSEWHERE.map((entry) => entry.file),
    ]) {
      expect(existsSync(join(web, path)), path).toBe(true);
    }
    const sorted = (paths: string[]) => [...paths].sort();
    expect(sorted(MONEY_FRACTION_ELSEWHERE.map((entry) => entry.file))).toEqual(
      sorted(
        FOCUS_SCOPE.filter((path) => path !== MONEY_COMPONENT).filter((path) =>
          read(path).includes("text-[0.56em]")
        )
      )
    );
  });

  it("a lista de foco em outro lugar ainda é verdade (uma lista velha deixaria passar outra coisa)", () => {
    expect(FOCUS_ELSEWHERE.map((entry) => entry.file)).toEqual([
      "src/app-shell/state-panel.tsx",
      "src/ui/dialog-layout.ts",
      "src/ui/dropdown-menu.tsx",
      "src/ui/input-group.tsx",
      "src/ui/popover.tsx",
      "src/sign-in/entry-ui.tsx",
    ]);
    for (const entry of FOCUS_ELSEWHERE) {
      expect(FOCUS_SCOPE, entry.file).toContain(entry.file);
      expect(outlineStrings(entry.file, read(entry.file))).toHaveLength(
        entry.strings
      );
    }
  });

  it("os títulos quebram com text-wrap: balance, na camada base (t439)", () => {
    const sheet = withoutComments(read(TOKEN_SHEET));
    const base = sheet.slice(sheet.lastIndexOf("@layer base"));
    expect(base).toMatch(BALANCED_TITLES);
  });

  it("com prefers-reduced-motion: reduce a base zera animação e transição (a medida está em e2e-pwa)", () => {
    const sheet = withoutComments(read(TOKEN_SHEET));
    const block = sheet.slice(
      sheet.indexOf("@media (prefers-reduced-motion: reduce)")
    );
    expect(block).toContain("animation-duration: 0.01ms !important");
    expect(block).toContain("animation-iteration-count: 1 !important");
    expect(block).toContain("transition-duration: 0.01ms !important");
    expect(block).toContain("::before");
    expect(block).toContain("::after");
  });
});

describe("controle: a largura do botão de ação da página", () => {
  it.each([
    'className="w-full sm:w-fit"',
    'className="max-sm:w-full"',
    'className="sm:w-auto"',
    'className="touch:sm:w-fit"',
    'className="hover:max-sm:w-full p-2"',
    'className="sm:w-fit!"',
    'className="!sm:w-fit"',
    'className="sm:!w-fit"',
    'className="min-sm:w-fit"',
    'className="min-sm:w-auto"',
    'cn("w-full", open && "sm:w-fit")',
  ])("%s é reprovado", (text) => {
    expect(pageActionWidthFaults("src/home/x.tsx", text).join("\n")).toContain(
      "ação da página: use `max-md:w-full`"
    );
  });

  it.each([
    'className="max-md:w-full"',
    'className="w-full md:w-fit"',
    'className="md:w-fit"',
    'className="max-sm:w-fit"',
    'className="w-full"',
    '// className="sm:w-fit"',
  ])("%s passa", (text) => {
    expect(pageActionWidthFaults("src/home/x.tsx", text)).toEqual([]);
  });

  it("o arquivo da lista passa e o mesmo texto em outro arquivo reprova; .ts não é lido", () => {
    const text = 'className="w-full sm:w-fit"';
    expect(pageActionWidthFaults("src/ui/date-picker.tsx", text)).toEqual([]);
    expect(pageActionWidthFaults("src/ui/outro.tsx", text)).toHaveLength(1);
    expect(
      pageActionWidthFaults("src/ui/date-picker.tsx", `${text} ${text}`)
    ).toHaveLength(1);
    expect(pageActionWidthFaults("src/ui/date-picker.tsx", "")).toHaveLength(1);
    expect(pageActionWidthFaults("src/home/x.ts", text)).toEqual([]);
    expect(
      pageActionWidthFaults("src/home/x.tsx", text, [
        { file: "src/home/x.tsx", tokens: 1 },
      ])
    ).toEqual([]);
  });
});

describe("controle: as regras de fonte pegam o que existem para pegar", () => {
  const faultsOf = (text: string, path = "src/ui/x.tsx") =>
    sourceFaults(path, text);

  it.each([
    ["color: #fff;", "cor fora do OKLCH"],
    ["background: rgb(0 0 0 / 40%);", "cor fora do OKLCH"],
    ["color: hsl(10 20% 30%);", "cor fora do OKLCH"],
    ['className="bg-[#0f0] p-2"', "cor fora do OKLCH"],
    ["color: oklch(0.2 0.01 85);", "literal oklch"],
    ["border-color: red;", "cor por nome"],
    ['className="text-red-500 p-2"', "classe da paleta"],
    ['className="bg-white"', "classe da paleta"],
    ["border: 1px solid red;", "cor por nome"],
    ["box-shadow: 0 0 0 3px lightgray;", "cor por nome"],
    ['style={{ color: "white" }}', "cor por nome"],
    ['<path fill="rebeccapurple" />', "cor por nome"],
    ['className="bg-white!"', "classe da paleta"],
    ['className="!bg-white"', "classe da paleta"],
    ['className="border-t-red-500 p-2"', "classe da paleta"],
    ['className="hover:bg-white/[0.5]"', "classe da paleta"],
    ['className="ring-offset-white"', "classe da paleta"],
    ["color: color(srgb 1 0 0);", "cor fora do OKLCH"],
    ["background: oklch(0 0 0);", "literal oklch"],
  ])("%s", (text, fault) => {
    expect(faultsOf(text).join("\n")).toContain(fault);
  });

  it.each([
    [
      'className="data-open:animate-in data-closed:animate-out"',
      "src/ui/x.tsx",
    ],
    [
      'cn("grid", open && "transition-[grid-template-rows,opacity]")',
      "src/ui/x.tsx",
    ],
    ['className="transition duration-200"', "src/ui/x.tsx"],
    ['className="has-[>[data-slot=x]]:transition-colors"', "src/ui/x.tsx"],
    // essential only where the inventory put it
    ['className="animate-pulse"', "src/ui/x.tsx"],
  ])("%s em %s anima no celular e é reprovado", (text, path) => {
    expect(phoneMotionFaults(path, text).join("\n")).toContain(
      "movimento no celular"
    );
  });

  it.each([
    [
      'className="motion-full:data-open:animate-in motion-full:duration-100"',
      "src/ui/x.tsx",
    ],
    [
      'className="animate-none transition-none motion-reduce:transition-none"',
      "src/ui/x.tsx",
    ],
    ['className="animate-pulse rounded-md"', "src/ui/skeleton.tsx"],
    ["<Area animate={false} transition={transition} />", "src/ui/x.tsx"],
    ["/* data-open:animate-in in a comment */", "src/ui/x.tsx"],
    ['className="data-open:animate-in"', "src/ui/x.css"],
  ])("%s em %s passa", (text, path) => {
    expect(phoneMotionFaults(path, text)).toEqual([]);
  });

  it.each([
    "@keyframes pulso { to { opacity: 0.5 } }",
    ".x { animation: pulso 1s infinite }",
    ".x { animation-name: pulso }",
  ])("%s num CSS novo é reprovado", (text) => {
    expect(faultsOf(text, "src/ui/x.css").join("\n")).toContain(
      "animação própria"
    );
    expect(faultsOf(text, "../../packages/ui/src/theme.css")).toEqual([]);
  });

  it.each([
    ["color: oklch(0.2 0.01 85);", "../../packages/ui/src/theme.css"],
    [
      "mask-image: linear-gradient(oklch(0 0 0), transparent);",
      "src/styles/shadcn-tailwind.css",
    ],
    [
      "background: color-mix(in oklch, var(--mark) 24%, transparent);",
      "src/ui/x.tsx",
    ],
    ["color: var(--foreground); background: transparent;", "src/ui/x.tsx"],
    ['className="-translate-x-1/2 translate-y-0.5 size-4"', "src/ui/x.tsx"],
    [
      'className="data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-[side=top]:slide-in-from-bottom-2 animate-bounce"',
      "src/ui/x.tsx",
    ],
    ['className="animate-pulse rounded-md bg-muted"', "src/ui/x.tsx"],
    [
      "/* #fff and rgb(0 0 0) in a comment */ color: var(--ink);",
      "src/ui/x.css",
    ],
    ["background: oklch(from currentColor l c h / 20%);", "src/styles/x.css"],
    ["<p>Pre&#8212;ço</p>", "src/ui/x.tsx"],
    ['<a href="#add-item">Adicionar</a>', "src/ui/x.tsx"],
    ["white-space: nowrap; --white: 1; color: var(--white);", "src/ui/x.css"],
    ['className="bg-white-glove text-red-hot"', "src/ui/x.tsx"],
    [
      "@keyframes rise { to { opacity: 1 } }",
      "../../packages/ui/src/theme.css",
    ],
  ])("%s passa", (text, path) => {
    expect(faultsOf(text, path)).toEqual([]);
  });
  it.each([
    'className="grid gap-2 outline-none"',
    'className="outline-none" tabIndex={-1}',
    'cn("text-section outline-none", className)',
    'className="md:outline-none"',
    'className="outline-hidden"',
    'className="outline-none!"',
    'className="!outline-none"',
    'className="outline-0 p-2"',
    'className="outline-transparent"',
    'className="[outline:none] p-2"',
    // a focus variant of something that draws nothing is not a ring
    'className="outline-none focus:text-red-500"',
    'className="outline-none has-[>svg]:gap-1"',
    'className="outline-none focus-visible:ring-0"',
    'className="outline-none hover:bg-accent"',
  ])("%s: tirar o contorno sem anel é reprovado", (text) => {
    expect(outlineStrings("src/x.tsx", text)).toHaveLength(1);
  });

  it.each([
    'className="focus-ring grid gap-2"',
    'className="outline-none focus-visible:ring-[3px] focus-visible:ring-ring/30"',
    'className="outline-none has-[:focus-visible]:ring-3"',
    'className="outline-none has-[[data-slot=control]:focus-visible]:border-ring"',
    'className="outline-hidden focus:bg-accent"',
    'className="outline-none focus-visible:outline-3 focus-visible:outline-ring"',
    '/* className="outline-none" in a comment */',
    'className="outline-offset-2 outline-3"',
  ])("%s: passa na regra do foco", (text) => {
    expect(outlineStrings("src/x.tsx", text)).toEqual([]);
  });

  it("dinheiro: rem, px, text livre ao lado de tabular-nums e a fração do R$ fora do Money reprovam (controle plantado)", () => {
    const money = (text: string, path = "src/ui/money.tsx") =>
      moneyFontFaults(path, text);
    expect(money('const a = "font-semibold text-[1.75rem]";').join()).toContain(
      "rem ou px"
    );
    expect(money('const a = "md:text-[28px] p-2";').join()).toContain(
      "rem ou px"
    );
    expect(money('const a = "tabular-nums text-[0.9em]";').join()).toContain(
      "tabular-nums"
    );
    expect(money('const a = "text-value-lg tabular-nums";')).toEqual([]);
    expect(money('const a = "font-medium text-[0.56em]";')).toEqual([]);
    expect(
      money('const a = "text-[0.56em]";', "src/home/home-kpi-cards.tsx").join()
    ).toContain("fora de ui/money.tsx");
    expect(
      money('const a = "text-[0.72em]";', "src/home/home-page.tsx").join()
    ).toContain("fora de ui/money.tsx");
    const strip =
      'const a = "min-[56.25rem]:text-[1.5rem]"; const b = "x:text-[1.25rem]"; const c = "y:text-[1.125rem]"; const d = "text-[0.56em]";';
    expect(money('const d = "text-[0.56em]";', "src/ui/kpi-card.tsx")).toEqual(
      []
    );
    expect(money(strip, "src/ui/kpi-card.tsx").join()).toContain(
      "3 texto(s) com tamanho em rem ou px em dinheiro, e a lista diz 0"
    );
    expect(
      money(
        'const a = "text-[1.3125rem] tabular-nums";',
        "src/home/home-kpi-cards.tsx"
      ).join()
    ).toContain(
      "1 texto(s) com tamanho em rem ou px em dinheiro, e a lista diz 0"
    );
    expect(
      money(
        `${strip} const e = "text-[0.56em] text-[0.72em]";`,
        "src/ui/kpi-card.tsx"
      ).join()
    ).toContain("a lista diz 1");
    expect(money(strip, "src/dashboard/result-cards.tsx").join()).toContain(
      "3 texto(s) com tamanho em rem ou px em dinheiro, e a lista diz 0"
    );
    expect(money('// "text-[1.75rem]" in a comment')).toEqual([]);
  });

  it("tabular-nums e font-mono fora de Money, Figure e dos gráficos reprovam, e a lista exata reprova o que entrou (controle plantado)", () => {
    const fault = (text: string, path = "src/home/home-page.tsx") =>
      numberFontFaults(path, text);
    expect(fault('const a = "text-sm tabular-nums";').join()).toContain(
      "1 tabular-nums ou font-mono"
    );
    expect(fault('const a = "font-mono text-xs";')).not.toEqual([]);
    expect(fault('const a = "md:tabular-nums";')).not.toEqual([]);
    expect(fault('const a = "!tabular-nums";')).not.toEqual([]);
    expect(fault("const a = `p-2 font-mono`;")).not.toEqual([]);
    expect(
      fault('const a = "[font-variant-numeric:tabular-nums]";')
    ).not.toEqual([]);
    for (const form of [
      "font-(family-name:--font-mono)",
      "font-[family-name:var(--font-mono)]",
      "font-[Geist_Mono]",
      "md:font-[Geist_Mono]",
      "[font-family:var(--font-mono)]",
    ]) {
      expect(fault(`const a = "p-2 ${form}";`)).not.toEqual([]);
    }
    expect(fault('const a = { fontFamily: "var(--font-mono)" };')).not.toEqual(
      []
    );
    expect(
      fault('const a = { fontFamily: "Geist Mono, monospace" };')
    ).not.toEqual([]);
    expect(
      fault('const a = { fontFamily: "Arial, Helvetica, monospace" };')
    ).toEqual([]);
    expect(fault('const a = "font-[family-name:var(--font-sans)]";')).toEqual(
      []
    );
    expect(fault('const a = "tabular-nums-not font-monospace";')).toEqual([]);
    expect(fault('// "tabular-nums" in a comment')).toEqual([]);
    expect(
      fault('const a = "tabular-nums";', "src/home/home-page.css")
    ).toEqual([]);
    for (const home of [
      "src/ui/money.tsx",
      "src/ui/figure.tsx",
      "src/ui/charts/chart-text.tsx",
      "src/ui/bklit/charts/y-axis.tsx",
    ]) {
      expect(fault('const a = "font-mono tabular-nums";', home)).toEqual([]);
    }
    expect(
      fault('const a = "tabular-nums";', "src/ui/kpi-card.tsx").join()
    ).toContain("a lista diz 7");
    expect(fault('const a = "tabular-nums";', "src/ui/calendar.tsx")).toEqual(
      []
    );
    expect(
      fault(
        'const a = "tabular-nums tabular-nums";',
        "src/ui/calendar.tsx"
      ).join()
    ).toContain("a lista diz 1");
    expect(fault('const a = "p-2";', "src/ui/calendar.tsx").join()).toContain(
      "0 tabular-nums ou font-mono"
    );
    for (const moved of [
      "src/home/home-figures.tsx",
      "src/dashboard/result-chain.tsx",
    ]) {
      expect(fault('const a = "tabular-nums";', moved).join()).toContain(
        "a lista diz 0"
      );
    }
    expect(fault('const a = "p-2";', "src/ui-vizinha/outra.tsx")).toEqual([]);
    expect(
      fault('const a = "p-2 tabular-nums";', "src/ui/charts-vizinha.tsx")
    ).not.toEqual([]);
  });

  it("formatBrlAmount como filho do JSX reprova; passar o texto ao Money e montar um texto para o MoneyText não (controle plantado)", () => {
    expect(
      brlInJsxFaults("src/x.tsx", "<span>{formatBrlAmount(total)}</span>")
    ).not.toEqual([]);
    expect(
      brlInJsxFaults(
        "src/x.tsx",
        "const a = `Total $".concat("{formatBrlAmount(total)}`;")
      )
    ).toEqual([]);
    for (const jsx of [
      "<b>{`Total $".concat("{formatBrlAmount(x)}`}</b>"),
      "<b>{cond ? formatBrlAmount(x) : '-'}</b>",
      "<b>{a && formatBrlAmount(x)}</b>",
      "<b>{a ?? formatBrlAmount(x)}</b>",
      "<b>{a || formatBrlAmount(x)}</b>",
      "<b>{String(formatBrlAmount(x))}</b>",
      "<b children={formatBrlAmount(x)} />",
      "<b>{ok ? '-' : formatBrlAmount(x)}</b>",
    ]) {
      expect(brlInJsxFaults("src/x.tsx", jsx), jsx).not.toEqual([]);
    }
    expect(
      brlInJsxFaults(
        "src/x.tsx",
        "<MoneyText text={`Total $".concat("{formatBrlAmount(x)}`} />")
      )
    ).toEqual([]);
    expect(
      brlInJsxFaults("src/x.tsx", "<Money text={formatBrlAmount(total)} />")
    ).toEqual([]);
    expect(
      brlInJsxFaults(
        "src/x.tsx",
        "<Money text={cond ? formatBrlAmount(a) : formatBrlAmount(b)} />"
      )
    ).toEqual([]);
    expect(
      brlInJsxFaults("src/x.tsx", "const text = formatBrlAmount(total);")
    ).toEqual([]);
    expect(
      brlInJsxFaults("src/x.tsx", "// {formatBrlAmount(total)} in a comment")
    ).toEqual([]);
  });

  it("R$ escrito à mão numa lista reprova, e só nos arquivos da lista (controle plantado)", () => {
    const list = "src/sales/sale-history-list.tsx";
    expect(
      handTypedReaisFaults(list, "<span>R$ {total}</span>").join()
    ).toContain("escrito à mão");
    expect(handTypedReaisFaults(list, 'const a = "R$ 10,00";')).not.toEqual([]);
    expect(handTypedReaisFaults(list, "<Money text={total} />")).toEqual([]);
    expect(handTypedReaisFaults(list, '// "R$ 10,00" in a comment')).toEqual(
      []
    );
    expect(
      handTypedReaisFaults("src/home/home-page.tsx", "<span>R$ 1</span>")
    ).toEqual([]);
  });

  it("hífen antes do R$ em .tsx e .ts reprova com a correção na mensagem; o menos tipográfico, o formatador, comentário, teste e outra extensão não (controle plantado)", () => {
    const hyphen = "-R$ 12,00";
    const minus = "\u2212R$ 12,00";
    expect(
      typedHyphenReaisFaults("src/x.tsx", `<span>${hyphen}</span>`).join()
    ).toContain("use formatBrlAmount");
    expect(
      typedHyphenReaisFaults("src/x.tsx", `const a = "${hyphen}";`)
    ).not.toEqual([]);
    expect(
      typedHyphenReaisFaults("src/x.tsx", `<Money text={\`${hyphen}\`} />`)
    ).not.toEqual([]);
    expect(
      typedHyphenReaisFaults("src/x.tsx", `const a = "${minus}";`)
    ).toEqual([]);
    expect(
      typedHyphenReaisFaults("src/x.tsx", "<Money text={formatBrlAmount(v)} />")
    ).toEqual([]);
    expect(
      typedHyphenReaisFaults("src/x.tsx", `// "${hyphen}" in a comment`)
    ).toEqual([]);
    expect(
      typedHyphenReaisFaults("src/x-model.ts", `const a = "${hyphen}";`).join()
    ).toContain("use formatBrlAmount");
    expect(
      typedHyphenReaisFaults("src/x-model.ts", `const a = \`${hyphen}\`;`)
    ).not.toEqual([]);
    expect(
      typedHyphenReaisFaults("src/x-model.ts", `const a = "${minus}";`)
    ).toEqual([]);
    expect(
      typedHyphenReaisFaults("src/x-model.ts", `// "${hyphen}" in a comment`)
    ).toEqual([]);
    expect(
      typedHyphenReaisFaults("src/x.css", `a::before { content: "${hyphen}"; }`)
    ).toEqual([]);
    expect(FOCUS_SCOPE.some((path) => path.endsWith(".ts"))).toBe(true);
    expect(FOCUS_SCOPE.filter((path) => TEST_FILE.test(path))).toEqual([]);
  });

  it("a lista exata reprova o que saiu dela e o que entrou (controle plantado)", () => {
    const one = [{ file: "src/ui/x.tsx", strings: 1 }];
    const bare = 'const a = "outline-none"; const b = "outline-none p-2";';
    const none = 'const a = "focus-ring p-2";';
    // a file that is not in the list, with a string without a ring
    expect(focusListFaults("src/ui/y.tsx", bare, one).join()).toContain(
      "lista diz 0"
    );
    // more strings than the list says
    expect(focusListFaults("src/ui/x.tsx", bare, one).join()).toContain(
      "2 string(s)"
    );
    // an old entry: the file no longer has the string
    expect(focusListFaults("src/ui/x.tsx", none, one).join()).toContain(
      "0 string(s)"
    );
    // the list and the file agree
    expect(
      focusListFaults("src/ui/x.tsx", 'const a = "outline-none";', one)
    ).toEqual([]);
  });
});

/**
 * "Atualizar" (DESIGN.md "A mesma ação é o mesmo componente"): the button that reads a screen again is
 * `RefreshButton` (`ui/refresh-button.tsx`), the only file with that text as the name of a button. The screens that
 * read again are scanned for JSX text that starts with "Atualizar" and for an `aria-label` that does, with no
 * exception. The closed-store panel is outside the scope on purpose: its label turns into "Atualizando…" and it is one of
 * three equal actions in a row (DESIGN.md, the "Atualizar" exception).
 */
const REFRESH_COMPONENT = "src/ui/refresh-button.tsx";
const REFRESH_SCOPE = [
  ...sourcesUnder("src/home"),
  ...sourcesUnder("src/dashboard"),
  ...sourcesUnder("src/inventory"),
  "src/sales/sale-page.tsx",
];
const REFRESH_TEXT = />\s*Atualizar\b[^<>{}]*</g;
const SPIN_OUTSIDE_MOTION_LEVEL = /(?<!motion-full:)animate-spin/;
const REFRESH_LABEL = /aria-label=["{`'\s]*Atualizar/g;
export function refreshButtonFaults(path: string, text: string): string[] {
  if (path === REFRESH_COMPONENT) {
    return [];
  }
  const code = withoutComments(text);
  const found =
    (code.match(REFRESH_TEXT)?.length ?? 0) +
    (code.match(REFRESH_LABEL)?.length ?? 0);
  return found === 0
    ? []
    : [`${found} "Atualizar" escrito(s) fora do RefreshButton`];
}

describe('"Atualizar" é um componente só (L1-5, AC-5.1)', () => {
  it("o escopo cobre as cinco telas que releem", () => {
    for (const screen of [
      "src/home/home-page.tsx",
      "src/dashboard/dashboard-page.tsx",
      "src/dashboard/goals-panel.tsx",
      "src/inventory/inventory-page.tsx",
      "src/sales/sale-page.tsx",
    ]) {
      expect(REFRESH_SCOPE, screen).toContain(screen);
    }
  });

  it.each(REFRESH_SCOPE)(
    "%s: sem 'Atualizar' fora do RefreshButton",
    (path) => {
      expect(refreshButtonFaults(path, read(path))).toEqual([]);
    }
  );

  it("o botão de verdade está no componente e as telas já migradas o usam", () => {
    expect(withoutComments(read(REFRESH_COMPONENT))).toContain(">Atualizar<");
    for (const screen of [
      "src/home/home-page.tsx",
      "src/dashboard/dashboard-page.tsx",
      "src/dashboard/goals-panel.tsx",
      "src/inventory/inventory-page.tsx",
      "src/sales/sale-page.tsx",
    ]) {
      expect(read(screen), screen).toContain("<RefreshButton");
    }
  });

  it("o ícone só gira sob motion-full: e o botão diz aria-busy enquanto lê", () => {
    const code = withoutComments(read(REFRESH_COMPONENT));
    expect(code).toContain("motion-full:animate-spin");
    expect(code).not.toMatch(SPIN_OUTSIDE_MOTION_LEVEL);
    expect(code).toContain("aria-busy");
    expect(code).toContain('variant="outline"');
  });

  it("um 'Atualizar' escrito à mão reprova em qualquer tela, sem exceção (controle plantado)", () => {
    const screen = "src/dashboard/dashboard-page.tsx";
    expect(
      refreshButtonFaults(screen, "<Button>\n  Atualizar\n</Button>").join()
    ).toContain('1 "Atualizar"');
    expect(
      refreshButtonFaults(screen, "<Button>Atualizar metas</Button>")
    ).not.toEqual([]);
    expect(
      refreshButtonFaults(screen, '<Button aria-label="Atualizar metas" />')
    ).not.toEqual([]);
    expect(refreshButtonFaults(screen, "<RefreshButton busy={b} />")).toEqual(
      []
    );
    expect(refreshButtonFaults(screen, '// "Atualizar" in a comment')).toEqual(
      []
    );
    for (const file of [
      "src/inventory/inventory-page.tsx",
      "src/sales/sale-page.tsx",
    ]) {
      expect(
        refreshButtonFaults(file, "<Button>\n  Atualizar\n</Button>").join(),
        file
      ).toContain('1 "Atualizar"');
      expect(
        refreshButtonFaults(
          file,
          "<Button>Atualizar estoque e perfis</Button>"
        ),
        file
      ).not.toEqual([]);
    }
    expect(
      refreshButtonFaults(REFRESH_COMPONENT, "<span>Atualizar</span>")
    ).toEqual([]);
  });
});

/**
 * "Mesmo botão, mesmo nome" (DESIGN.md "Sublinhado só em link dentro de texto corrido"): "Esconder valores" has one
 * size, so no screen passes `size` to it; `variant="link"` has the radius of a control, not `rounded-sm`; and the
 * action of a card that is a secondary link ("Ver o que falta") is a text-only button, not `variant="link"`.
 */
const HIDE_VALUES_SIZE = /<HideValuesButton\b[^>]*\bsize=/;
const LINK_VARIANT_LINE = /^\s*link:\s*"[^"]*"/m;
const SMALL_RADIUS = /\brounded-(?:sm|xs|none)\b/;
const LINK_AS_CARD_ACTION = /variant(?:=["{]+["']?|:\s*["'])link\b/;
const CARD_ACTION_SCREENS = ["src/dashboard/quality-banner.tsx"];

export function sameButtonFaults(path: string, text: string): string[] {
  const code = withoutComments(text);
  const faults: string[] = [];
  if (HIDE_VALUES_SIZE.test(code)) {
    faults.push("HideValuesButton recebe `size`: é um tamanho só");
  }
  if (path === "src/ui/button.tsx") {
    const line = LINK_VARIANT_LINE.exec(code)?.[0] ?? "";
    if (line === "" || SMALL_RADIUS.test(line)) {
      faults.push('`variant="link"` sem o raio de controle (rounded-md)');
    }
  }
  if (CARD_ACTION_SCREENS.includes(path) && LINK_AS_CARD_ACTION.test(code)) {
    faults.push("ação de cartão com variant=link: é botão só texto (ghost)");
  }
  return faults;
}

describe("mesmo botão, mesmo nome (L1-6, AC-6.1, AC-6.2, AC-6.5)", () => {
  const files = [
    "src/ui/button.tsx",
    "src/ui/hidden-values.tsx",
    "src/home/home-page.tsx",
    "src/dashboard/dashboard-page.tsx",
    ...CARD_ACTION_SCREENS,
  ];

  it.each(files)("%s: passa", (path) => {
    expect(sameButtonFaults(path, read(path))).toEqual([]);
  });

  it("o botão de verdade existe onde a regra olha (ninguém passa nesta por não ter o que ler)", () => {
    expect(read("src/ui/button.tsx")).toMatch(LINK_VARIANT_LINE);
    expect(read("src/dashboard/quality-banner.tsx")).toContain(
      'variant="ghost"'
    );
  });

  it("a volta de cada uma reprova (controle plantado)", () => {
    expect(
      sameButtonFaults(
        "src/dashboard/dashboard-page.tsx",
        '<HideValuesButton size="sm" />'
      )
    ).toHaveLength(1);
    expect(
      sameButtonFaults("src/home/home-page.tsx", "<HideValuesButton />")
    ).toEqual([]);
    expect(
      sameButtonFaults(
        "src/ui/button.tsx",
        '  link: "h-auto rounded-sm px-0 underline",'
      )
    ).toHaveLength(1);
    expect(
      sameButtonFaults("src/ui/button.tsx", '  link: "h-auto px-0 underline",')
    ).toEqual([]);
    expect(
      sameButtonFaults(
        "src/dashboard/quality-banner.tsx",
        '<Button size="sm" variant="link" />'
      )
    ).toHaveLength(1);
    expect(
      sameButtonFaults(
        "src/dashboard/quality-banner.tsx",
        '<Button size="sm" variant="ghost" />'
      )
    ).toEqual([]);
  });
});

/**
 * "Uma lista de atalhos de período" (DESIGN.md "Período (`DateRangePicker`)", L2-1, AC-1.6): the names of the shortcuts
 * live in `src/ui/date-range-shortcuts.ts` and a screen only chooses which ones it shows. A name written anywhere else
 * in `src/` is a second list that drifts. The one exception is the "Este mês" button of the month picker of the
 * Despesas: it chooses the competence month, not a range, and the list says so by name.
 */
const SHORTCUT_LIST = "src/ui/date-range-shortcuts.ts";
const SHORTCUT_NAMES = [
  "Este mês",
  "Mês passado",
  "Últimos 30 dias",
  "Este ano",
] as const;
const OWN_SHORTCUT_NAME: Readonly<Record<string, readonly string[]>> = {
  "src/expenses/month-picker.tsx": ["Este mês"],
};

export function shortcutNameFaults(path: string, text: string): string[] {
  if (path === SHORTCUT_LIST) {
    return [];
  }
  const code = withoutComments(text);
  const own = OWN_SHORTCUT_NAME[path] ?? [];
  return SHORTCUT_NAMES.filter(
    (name) => code.includes(name) && !own.includes(name)
  ).map((name) => `"${name}" escrito fora de ${SHORTCUT_LIST}`);
}

export function shortcutFaultsOver(
  sources: ReadonlyArray<{ path: string; text: string }>
): string[] {
  return sources.flatMap(({ path, text }) =>
    shortcutNameFaults(path, text).map((fault) => `${path}: ${fault}`)
  );
}

describe("a lista de atalhos mora num arquivo só (L2-1, AC-1.6)", () => {
  const files = sourcesUnder("src");

  it("a árvore foi lida e a lista está nela", () => {
    expect(files.length).toBeGreaterThan(500);
    expect(files).toContain(SHORTCUT_LIST);
    expect(files).toContain("src/dashboard/period-picker.tsx");
    expect(files).toContain("src/dashboard/result-period.ts");
    expect(files.filter((path) => path.includes(".test."))).toEqual([]);
  });

  it("nenhum arquivo de src escreve o nome de um atalho", () => {
    expect(
      shortcutFaultsOver(files.map((path) => ({ path, text: read(path) })))
    ).toEqual([]);
  });

  it("a lista tem os seis atalhos e a exceção é exata: o arquivo dela ainda escreve o nome", () => {
    const listed = withoutComments(read(SHORTCUT_LIST));
    for (const name of [...SHORTCUT_NAMES, "Hoje", "7 dias"]) {
      expect(listed, name).toContain(name);
    }
    expect(Object.keys(OWN_SHORTCUT_NAME)).toEqual([
      "src/expenses/month-picker.tsx",
    ]);
    for (const [path, names] of Object.entries(OWN_SHORTCUT_NAME)) {
      for (const name of names) {
        expect(withoutComments(read(path)), `${path}: ${name}`).toContain(name);
      }
    }
  });

  it("o Resultado, o Histórico e as Metas escolhem da lista, sem lista própria (controle)", () => {
    expect(read("src/dashboard/period-picker.tsx")).toContain("shortcuts=");
    expect(read("src/ui/date-range-picker.tsx")).toContain("shortcutsOf(");
  });

  it("a varredura da árvore reprova uma lista própria plantada numa tela e nomeia o arquivo (controle plantado)", () => {
    const planted = [
      { path: SHORTCUT_LIST, text: '{ label: "Este mês" }' },
      {
        path: "src/expenses/month-picker.tsx",
        text: "<button>Este mês</button>",
      },
      {
        path: "src/dashboard/period-picker.tsx",
        text: 'const shortcuts = ["Este mês", "Este ano"];',
      },
      {
        path: "src/sales/sale-history-filters.tsx",
        text: "const own = `Últimos 30 dias`;",
      },
      { path: "src/goals/goals-page.tsx", text: "// Mês passado" },
    ];
    expect(shortcutFaultsOver(planted)).toEqual([
      `src/dashboard/period-picker.tsx: "Este mês" escrito fora de ${SHORTCUT_LIST}`,
      `src/dashboard/period-picker.tsx: "Este ano" escrito fora de ${SHORTCUT_LIST}`,
      `src/sales/sale-history-filters.tsx: "Últimos 30 dias" escrito fora de ${SHORTCUT_LIST}`,
    ]);
    expect(
      shortcutFaultsOver([
        ...planted.filter(
          ({ path }) => path !== "src/dashboard/period-picker.tsx"
        ),
        {
          path: "src/expenses/month-picker.tsx",
          text: "<button>Mês passado</button>",
        },
      ])
    ).toEqual([
      `src/sales/sale-history-filters.tsx: "Últimos 30 dias" escrito fora de ${SHORTCUT_LIST}`,
      `src/expenses/month-picker.tsx: "Mês passado" escrito fora de ${SHORTCUT_LIST}`,
    ]);
  });

  it("um nome escrito à mão reprova, e a lista e a exceção não (controle plantado)", () => {
    expect(
      shortcutNameFaults(
        "src/dashboard/period-picker.tsx",
        '<button>Este mês</button> const a = "Últimos 30 dias";'
      )
    ).toHaveLength(2);
    expect(
      shortcutNameFaults(
        "src/sales/sale-history-filters.tsx",
        'const labels = ["Mês passado"];'
      )
    ).toHaveLength(1);
    expect(
      shortcutNameFaults("src/dashboard/x.ts", "// Este mês e Este ano")
    ).toEqual([]);
    expect(shortcutNameFaults(SHORTCUT_LIST, '{ label: "Este mês" }')).toEqual(
      []
    );
    expect(
      shortcutNameFaults("src/expenses/month-picker.tsx", ">Este mês<")
    ).toEqual([]);
    expect(
      shortcutNameFaults("src/expenses/month-picker.tsx", ">Este ano<")
    ).toHaveLength(1);
  });
});

const UPPERCASE_CLASS = /^!?(?:uppercase|\[text-transform:uppercase\])!?$/;
const UPPERCASE_STYLE =
  /text-transform\s*:\s*uppercase|textTransform\s*:\s*["'`]uppercase|@apply\b[^;]*\buppercase\b/;
// `cn({ uppercase: flag })`: the key of the object has no quotes, so no string holds it
const UPPERCASE_KEY = /\b(?:cn|clsx|cva|twMerge)\([^)]*?\{[^}]*\buppercase\s*:/;

// a word of a sentence: capitalized, or closed by punctuation; no class is written like that
const SENTENCE_WORD = /^[A-ZÀ-Ý][a-zà-ÿ]+$|[a-zà-ÿ][.,?;]$/;

/** The words of the strings of a source that are class lists: a sentence that says "uppercase" is not one. */
const classTokensOutsideProse = (text: string) =>
  [...withoutComments(text).matchAll(STRING)].flatMap((match) => {
    const words = (match[1] ?? match[2] ?? match[3] ?? "")
      .split(SPACES)
      .filter(Boolean);
    return words.some((word) => SENTENCE_WORD.test(word)) ? [] : words;
  });

/** Capital letters set by the style: the `uppercase` class (with or without a variant) and `text-transform: uppercase`. */
export function uppercaseStyleFaults(path: string, text: string): string[] {
  const faults: string[] = [];
  const code = withoutComments(text);
  if (UPPERCASE_STYLE.test(code)) {
    faults.push("text-transform: uppercase");
  }
  if (UPPERCASE_KEY.test(code)) {
    faults.push("classe uppercase como chave de objeto");
  }
  if (!TS_OR_TSX.test(path)) {
    return faults;
  }
  for (const token of classTokensOutsideProse(text)) {
    // the utility is what follows the last variant; a `:` inside brackets is part of an arbitrary value
    const masked = token.replace(/\[[^\]]*\]/g, (part) =>
      part.replaceAll(":", "_")
    );
    const utility = masked.slice(masked.lastIndexOf(":") + 1);
    if (UPPERCASE_CLASS.test(utility) || UPPERCASE_CLASS.test(token)) {
      faults.push(`classe ${token}`);
    }
  }
  return faults;
}

/** The one place that keeps capital letters, with the reason: the POC of the offline persistence is a lab, not the app. */
const UPPERCASE_ELSEWHERE: readonly { file: string; why: string }[] = [
  {
    file: "src/offline-poc/offline-poc.css",
    why: "prova de conceito da persistência offline: folha própria, fora do app e das telas do lojista",
  },
];

/** The files that carry capital letters set by the style, outside the written exception; `readFile` is injected so a control can plant one. */
export function uppercaseScanFaults(
  paths: readonly string[],
  readFile: (path: string) => string
): string[] {
  const listed = UPPERCASE_ELSEWHERE.map((entry) => entry.file);
  return paths
    .filter((path) => !listed.includes(path))
    .flatMap((path) =>
      uppercaseStyleFaults(path, readFile(path)).map(
        (fault) => `${path}: ${fault}`
      )
    );
}

const UPPERCASE_PACKAGE_DIRS = [
  "../../packages/ui/src",
  "../catalog/src",
] as const;

describe("o app não tem caixa alta (L1-13, AC-13.2)", () => {
  const files = [
    ...sourcesUnder("src"),
    ...UPPERCASE_PACKAGE_DIRS.flatMap(sourcesUnder),
  ];

  it("a árvore de src foi lida, com o POC dentro", () => {
    expect(files.length).toBeGreaterThan(500);
    expect(files).toContain("src/expenses/expense-list.tsx");
    expect(files).toContain("src/offline-poc/offline-poc.css");
  });

  it("os pacotes de interface e o catálogo entram na varredura", () => {
    expect(files).toContain("../../packages/ui/src/theme.css");
    expect(files).toContain("../catalog/src/styles.css");
    expect(files).toContain("../catalog/src/views.tsx");
  });

  it("nenhum arquivo de src põe texto em caixa alta pelo estilo, fora da exceção", () => {
    expect(uppercaseScanFaults(files, read)).toEqual([]);
  });

  it("a exceção é exata: o arquivo dela ainda tem caixa alta e a razão está escrita", () => {
    expect(UPPERCASE_ELSEWHERE.map((entry) => entry.file)).toEqual([
      "src/offline-poc/offline-poc.css",
    ]);
    for (const entry of UPPERCASE_ELSEWHERE) {
      expect(entry.why.length, entry.file).toBeGreaterThan(20);
      expect(
        uppercaseStyleFaults(entry.file, read(entry.file)),
        entry.file
      ).not.toEqual([]);
    }
  });

  it.each([
    ['<p className="font-medium text-xs uppercase tracking-wide">', 1],
    ['<p className="md:uppercase">', 1],
    ['<p className="!uppercase">', 1],
    ['<p className="uppercase!">', 1],
    ['<p className="[text-transform:uppercase]">', 1],
    ['cn("grid", open && "uppercase")', 1],
    ["<p style={{ textTransform: 'uppercase' }}>", 1],
    [".label { text-transform: uppercase; }", 1],
    [".label{text-transform:uppercase}", 1],
    [".label { @apply font-medium uppercase; }", 1],
    ["cn({ uppercase: dense })", 1],
    ["cn('grid', { uppercase: dense, 'p-2': true })", 1],
  ])("%s reprova (controle plantado)", (text, count) => {
    const path = text.startsWith(".") ? "src/x.css" : "src/x.tsx";
    expect(uppercaseStyleFaults(path, text).length).toBeGreaterThanOrEqual(
      count
    );
  });

  it.each([
    ["../../packages/ui/src/x.tsx", '<p className="font-medium uppercase">'],
    ["../../packages/ui/src/x.css", ".label { text-transform: uppercase; }"],
    ["../catalog/src/x.tsx", '<p className="font-medium uppercase">'],
    ["../catalog/src/x.css", ".label { text-transform: uppercase; }"],
  ])(
    "caixa alta plantada em %s reprova na varredura (controle plantado)",
    (path, text) => {
      expect(
        UPPERCASE_PACKAGE_DIRS.some((dir) => path.startsWith(`${dir}/`))
      ).toBe(true);
      expect(uppercaseScanFaults([path], () => text)).toHaveLength(1);
    }
  );

  it("a exceção vale só para o caminho exato: o mesmo nome em outro lugar reprova (controle plantado)", () => {
    const plant = ".x { text-transform: uppercase; }";
    for (const path of [
      "../catalog/src/offline-poc/offline-poc.css",
      "../../packages/ui/src/offline-poc/offline-poc.css",
      "src/offline-poc/offline-poc.css.bak",
    ]) {
      expect(
        uppercaseScanFaults([path], () => plant),
        path
      ).toHaveLength(1);
    }
    expect(
      uppercaseScanFaults(["src/offline-poc/offline-poc.css"], () => plant)
    ).toEqual([]);
  });

  it.each([
    '<p className="font-medium text-muted-foreground text-support">',
    '<p className="normal-case">',
    '<p className="not-uppercase-ish lowercase capitalize">',
    "// uppercase tracking-wide",
    "/* text-transform: uppercase */",
    "const name = text.toUpperCase();",
    "const errors = { uppercase: 'password_missing_uppercase' };",
    ".label { @apply font-medium; }",
    'const message = "Password needs an uppercase letter.";',
    ".label { text-transform: none; }",
  ])("%s passa (controle plantado)", (text) => {
    const path = text.startsWith(".") ? "src/x.css" : "src/x.tsx";
    expect(uppercaseStyleFaults(path, text)).toEqual([]);
  });
});

/**
 * Link sublinhado (DESIGN.md "Link sublinhado é o `TextLink`"): `underline` é escrito em `ui/text-link.tsx` e em mais
 * nenhum arquivo do app, fora esta lista exata, cada um com a razão. A lista só encolhe: quem tira o último uso do
 * arquivo tira a linha dele daqui. Os e-mails escrevem `textDecoration` em estilo em linha, que o cliente de e-mail lê.
 */
const UNDERLINE_COMPONENT = "src/ui/text-link.tsx";
const UNDERLINE_EMAILS = "src/server/activation/emails/";
export const UNDERLINE_ELSEWHERE: readonly { file: string; why: string }[] = [
  {
    file: "src/home/home-kpi-cards.tsx",
    why: "o título do cartão do Resultado estimado é o link do cartão inteiro: o sublinhado ao passar o mouse é a única dica de que o cartão leva ao Resultado",
  },
  {
    file: "src/legal/legal-page.tsx",
    why: "texto legal: os links são parte do texto corrido dos Termos e da Política",
  },
  {
    file: "src/ui/alert.tsx",
    why: "o link que o aviso traz dentro da própria frase",
  },
  {
    file: "src/ui/button.tsx",
    why: "a variante `link` do Button, texto de ação dentro de uma frase (Tentar novamente ao lado do aviso)",
  },
  {
    file: "src/ui/calendar.tsx",
    why: "a marca do dia de hoje no calendário, que não é link",
  },
  {
    file: "src/ui/dialog.tsx",
    why: "o link que a descrição do diálogo traz dentro da própria frase",
  },
  {
    file: "src/ui/field.tsx",
    why: "o link que a descrição do campo traz dentro da própria frase",
  },
];

const UNDERLINE = /(?<![\w-])underline(?![\w])/;
const UNDERLINE_SCOPE = sourcesUnder("src").filter(
  (path) => !path.startsWith(UNDERLINE_EMAILS)
);

export function underlineFaults(
  files: readonly string[],
  source: (path: string) => string
): string[] {
  const allowed = new Set([
    UNDERLINE_COMPONENT,
    ...UNDERLINE_ELSEWHERE.map((entry) => entry.file),
  ]);
  return files
    .filter(
      (path) =>
        !(allowed.has(path) || path.startsWith(UNDERLINE_EMAILS)) &&
        UNDERLINE.test(withoutComments(source(path)))
    )
    .map(
      (path) =>
        `${path}: sublinhado fora do TextLink: use <TextLink> (link dentro de texto) ou um botão ghost (ação do bloco)`
    );
}

describe("o sublinhado de link mora no TextLink (item 12, AC-B2.5)", () => {
  it("a árvore de src foi lida", () => {
    expect(UNDERLINE_SCOPE.length).toBeGreaterThan(500);
    expect(UNDERLINE_SCOPE).toContain(UNDERLINE_COMPONENT);
    expect(UNDERLINE_SCOPE).toContain("src/sales/sale-detail-page.tsx");
  });

  it("nenhum arquivo de src escreve underline fora do TextLink e da lista", () => {
    expect(underlineFaults(UNDERLINE_SCOPE, read)).toEqual([]);
  });

  it("o TextLink escreve o sublinhado e a lista é exata: cada arquivo dela ainda o usa e a razão está escrita", () => {
    expect(UNDERLINE.test(withoutComments(read(UNDERLINE_COMPONENT)))).toBe(
      true
    );
    expect(UNDERLINE_ELSEWHERE.map((entry) => entry.file)).toEqual(
      UNDERLINE_ELSEWHERE.map((entry) => entry.file).sort()
    );
    for (const entry of UNDERLINE_ELSEWHERE) {
      expect(entry.why.length, entry.file).toBeGreaterThan(20);
      expect(
        UNDERLINE.test(withoutComments(read(entry.file))),
        entry.file
      ).toBe(true);
    }
  });

  it.each([
    ['<a className="underline decoration-input underline-offset-4">', 1],
    ['<a className="hover:underline">', 1],
    ['<p className="[&_a]:underline">', 1],
    ['<a className={cn("text-sm", "underline")}>', 1],
    ["<a style={{ textDecoration: 'underline' }}>", 1],
    ["cn({ underline: active })", 1],
  ])("%s reprova num arquivo qualquer (controle plantado)", (text, count) => {
    expect(
      underlineFaults(["src/sales/sale-detail-page.tsx"], () => text)
    ).toHaveLength(count);
  });

  it("a exceção vale para o caminho exato: o mesmo nome em outra pasta reprova (controle plantado)", () => {
    const plant = '<a className="underline">';
    expect(underlineFaults(["src/ui/text-link.tsx"], () => plant)).toEqual([]);
    expect(underlineFaults(["src/x/text-link.tsx"], () => plant)).toHaveLength(
      1
    );
    expect(underlineFaults(["src/ui/alert.tsx.bak"], () => plant)).toHaveLength(
      1
    );
  });

  it.each([
    '<a className="no-underline">',
    '<a className="focus-ring rounded-sm no-underline!">',
    "// underline na documentação",
    "/* hover:underline */",
    'const name = "underlined";',
    "const underlineOffset = 4;",
  ])("%s passa (controle plantado)", (text) => {
    expect(
      underlineFaults(["src/sales/sale-detail-page.tsx"], () => text)
    ).toEqual([]);
  });
});

/**
 * Aba de tela (DESIGN.md "Abas"): a lista e a aba vêm do `ScreenTabList` e do `ScreenTabTrigger` (ou do `ScreenTabs`),
 * então altura, fonte, estado ativo e teclado são os mesmos em toda tela. `TabsList` e `TabsTrigger` só se importam em
 * `ui/` (o `SectionTabs` está em `ui/section-tabs.tsx`); o filtro de estado de uma lista é o `SegmentedFilter`. A lista abaixo é exata
 * e só encolhe, cada arquivo com a razão.
 */
const TABS_HOME = "src/ui/section-tabs.tsx";
const TABS_FOLDER = "src/ui/";
export const TABS_ELSEWHERE: readonly { file: string; why: string }[] = [
  {
    file: "src/ui-gallery/ui-gallery.tsx",
    why: "a galeria mostra o primitivo Tabs como ele é, ao lado do SectionTabs",
  },
];

const TABS_STATEMENT =
  /\b(?:import|export)\s+([^;'"`]*?)\s*from\s*(["'`])([^"'`]+)\2/g;
const TABS_DYNAMIC = /\bimport\s*\(\s*(["'`])([^"'`]+)\1/g;
const TABS_UI_MODULE =
  /^(?:@\/ui|(?:\.{1,2}\/)+(?:[\w-]+\/)*ui)\/tabs(?:\.tsx?)?$|^\.\/tabs(?:\.tsx?)?$/;
const TABS_BASE_MODULE = /^@base-ui\/react\/tabs(?:\/|$)/;
const TABS_BASE_BARREL = "@base-ui/react";
const TABS_NAME = /\bTabs\b/;
const TABS_PART = /\bTabs(?:List|Trigger)\b|\*/;
const TABS_BASE_JSX = /<Tabs\.(?:List|Tab)\b/;
const TABS_ROLE = /(?<!\[)\brole=(?:"tab"|'tab'|\{["'`]tab["'`]\})/;
const TABS_SCOPE = sourcesUnder("src").filter(
  (path) => !path.startsWith(UNDERLINE_EMAILS)
);

export function rawTabsFaults(
  files: readonly string[],
  source: (path: string) => string
): string[] {
  const allowed = new Set([
    TABS_HOME,
    ...TABS_ELSEWHERE.map((entry) => entry.file),
  ]);
  return files
    .filter((path) => {
      if (allowed.has(path) || path.startsWith(TABS_FOLDER)) {
        return false;
      }
      const code = withoutComments(source(path));
      const statements = [...code.matchAll(TABS_STATEMENT)].map(
        ([, clause = "", , specifier = ""]) => ({ clause, specifier })
      );
      const dynamic = [...code.matchAll(TABS_DYNAMIC)].map(
        ([, , specifier = ""]) => ({ clause: "*", specifier })
      );
      return (
        TABS_BASE_JSX.test(code) ||
        TABS_ROLE.test(code) ||
        [...statements, ...dynamic].some(
          ({ clause, specifier }) =>
            TABS_BASE_MODULE.test(specifier) ||
            (specifier === TABS_BASE_BARREL && TABS_NAME.test(clause)) ||
            (TABS_UI_MODULE.test(specifier) && TABS_PART.test(clause))
        )
      );
    })
    .map(
      (path) =>
        `${path}: TabsList/TabsTrigger fora de ui/: use SectionTabs (ou ScreenTabList + ScreenTabTrigger) para aba de tela e SegmentedFilter para filtro de lista`
    );
}

describe("a aba de tela mora no ScreenTabs (item 16, AC-B3.1)", () => {
  it("a árvore de src foi lida", () => {
    expect(TABS_SCOPE.length).toBeGreaterThan(500);
    expect(TABS_SCOPE).toContain(TABS_HOME);
    expect(TABS_SCOPE).toContain("src/expenses/expenses-page.tsx");
    expect(TABS_SCOPE).toContain("src/ui/segmented-filter.tsx");
  });

  it("nenhuma tela importa TabsList ou TabsTrigger fora do ScreenTabs, de ui/ e da lista", () => {
    expect(rawTabsFaults(TABS_SCOPE, read)).toEqual([]);
  });

  it("a lista é exata e ordenada: cada arquivo dela ainda importa o primitivo e a razão está escrita", () => {
    expect(TABS_ELSEWHERE.map((entry) => entry.file)).toEqual(
      TABS_ELSEWHERE.map((entry) => entry.file).sort()
    );
    for (const entry of TABS_ELSEWHERE) {
      expect(entry.why.length, entry.file).toBeGreaterThan(20);
      expect(
        rawTabsFaults([`${entry.file}.x`], () => read(entry.file)),
        entry.file
      ).toHaveLength(1);
    }
  });

  it("o ScreenTabs e o SegmentedFilter usam o primitivo, e as telas trocadas usam o SectionTabs ou o SegmentedFilter", () => {
    expect(read(TABS_HOME)).toMatch(TABS_PART);
    expect(read("src/ui/segmented-filter.tsx")).toMatch(TABS_PART);
    for (const path of [
      "src/dashboard/dashboard-page.tsx",
      "src/expenses/expenses-page.tsx",
      "src/catalog/product-dialog.tsx",
    ]) {
      expect(read(path), path).toContain("SectionTabs");
    }
    expect(
      read("src/catalog/product-import/import-preview-step.tsx")
    ).toContain("SegmentedFilter");
    expect(read("src/expenses/expense-filters.tsx")).toContain(
      "SegmentedFilter"
    );
  });

  it.each([
    'import { Tabs, TabsList, TabsTrigger } from "@/ui/tabs";',
    'import { TabsTrigger } from "@/ui/tabs";',
    'import { TabsList as List } from "@/ui/tabs";',
    'import {\n  Tabs,\n  TabsTrigger,\n} from "@/ui/tabs";',
    'import { TabsTrigger } from "../ui/tabs";',
    'import { TabsTrigger } from "../../ui/tabs";',
    'import * as T from "@/ui/tabs";',
    'import { Tabs } from "@base-ui/react/tabs";',
    'import { Tabs as TabsPrimitive } from "@base-ui/react/tabs";',
    'export { TabsList } from "@/ui/tabs";',
    'const tabs = await import("@/ui/tabs");',
    "const tabs = await import(`@/ui/tabs`);",
    'import { TabsTrigger } from "@/ui/tabs.tsx";',
    'export * from "@/ui/tabs";',
    'import { Tabs } from "@base-ui/react";\nconst x = <Tabs.List />;',
    'import { Tabs } from "@base-ui/react";',
    'import { List } from "@base-ui/react/tabs/list";',
    'const x = <Tabs.Tab value="a" />;',
    'const x = <button role="tab" />;',
    "const x = <button role={'tab'} />;",
  ])("%s reprova numa tela (controle plantado)", (text) => {
    expect(
      rawTabsFaults(["src/expenses/expenses-page.tsx"], () => text)
    ).toHaveLength(1);
  });

  it("a exceção vale para o caminho exato: o mesmo nome em outra pasta reprova (controle plantado)", () => {
    const plant = 'import { TabsTrigger } from "@/ui/tabs";';
    expect(rawTabsFaults([TABS_HOME], () => plant)).toEqual([]);
    expect(rawTabsFaults(["src/ui/segmented-filter.tsx"], () => plant)).toEqual(
      []
    );
    for (const path of [
      "src/x/screen-tabs.tsx",
      "src/ui-gallery/other.tsx",
      "src/ui-other/tabs.tsx",
      "src/app-shell/screen-tabs.tsx.bak",
    ]) {
      expect(
        rawTabsFaults([path], () => plant),
        path
      ).toHaveLength(1);
    }
  });

  it.each([
    'import { Tabs, TabsContent } from "@/ui/tabs";',
    'import { ScreenTabList, ScreenTabTrigger } from "../app-shell/screen-tabs";',
    'import { SegmentedFilter } from "@/ui/segmented-filter";',
    "// import { TabsTrigger } from '@/ui/tabs';",
    "/* TabsList from @/ui/tabs */",
    'import { TabsTrigger } from "./tabs-trigger";',
    'const name = "TabsTrigger";',
    'const x = document.querySelector(\'[role="tab"][aria-selected="true"]\');',
    'import { Button } from "@base-ui/react/button";',
    '// <Tabs.List /> e role="tab" na documentação',
  ])("%s passa (controle plantado)", (text) => {
    expect(
      rawTabsFaults(["src/expenses/expenses-page.tsx"], () => text)
    ).toEqual([]);
  });
});

/**
 * "Tentar novamente" (DESIGN.md "Tentar novamente é o RetryButton"): the button of a notice that says a read failed is
 * `RetryButton` (`ui/retry-button.tsx`), which imports the phrase from `lib/retry-text.ts`, the one file that writes it
 * as a string of its own, besides the exact list below, each entry with its reason. `variant="link"` is for a link inside a paragraph
 * (rule 9), so a "Tentar novamente" written by hand fails here in any variant. The button that resends a sale of unknown outcome is another
 * action (listed below), and a sentence that mentions the button is neither the JSX text nor the whole string of one.
 */
const RETRY_COMPONENT = "src/ui/retry-button.tsx";
export const RETRY_ELSEWHERE: readonly { file: string; why: string }[] = [
  {
    file: "src/app-shell/app-shell.tsx",
    why: "a falha do app: botão de tinta, a única ação do painel (DESIGN.md, estado de falha do app)",
  },
  {
    file: "src/app-shell/error-boundary.tsx",
    why: "a falha da tela: botão de tinta, a única ação do painel (DESIGN.md, estado de falha do app)",
  },
  {
    file: "src/home/home-page.tsx",
    why: "a linha de apoio ao lado do período, não um aviso: botão só texto (`ghost`), como a regra 9 pede",
  },
  {
    file: "src/inventory/stock-command-model.ts",
    why: "o rótulo do botão que reenvia o mesmo comando de estoque de resultado desconhecido: não relê uma tela e a garantia vai na frase do aviso",
  },
  {
    file: "src/legal/legal-frame.tsx",
    why: "o texto legal é uma página fora do shell, com o botão de contorno grande da página",
  },
  {
    file: "src/lib/retry-text.ts",
    why: "a fonte única da frase: o RETRY_TEXT que a peça e as telas importam",
  },
  {
    file: "src/offline-poc/outbox-lab.tsx",
    why: "laboratório do outbox, feito de `<button>` crus: não é uma tela do produto",
  },
  {
    file: "src/offline/attention-panel.tsx",
    why: "a ação de um comando guardado na fila de pendências, que o envia de novo: não relê uma tela",
  },
  {
    file: "src/organization/closed-store-model.ts",
    why: "o rótulo do botão do aviso da Loja encerrada, que vira Atualizando…: o RetryButton tem o rótulo fixo e a tela usa o Button",
  },
  {
    file: "src/sales/sale-cancellation-model.ts",
    why: "o rótulo do botão que reenvia o mesmo cancelamento de resultado desconhecido: não relê uma tela e a garantia vai na frase do aviso",
  },
  {
    file: "src/sales/sale-form-model.ts",
    why: "o rótulo do botão de envio da venda de resultado desconhecido, que reenvia o mesmo pedido: não relê uma tela e a garantia vai na frase do aviso",
  },
  {
    file: "src/sales/sale-return-model.ts",
    why: "o rótulo do botão que reenvia a mesma devolução de resultado desconhecido: não relê uma tela e a garantia vai na frase do aviso",
  },
  {
    file: "src/sign-in/password-texts.ts",
    why: "o rótulo do botão de contorno do login e do desafio (`EntryRetry`), página fora do shell",
  },
  {
    file: "src/sign-in/sign-in-texts.ts",
    why: "o rótulo do botão de contorno do login com o Google desligado, página fora do shell",
  },
];

const RETRY_JSX_TEXT = />\s*Tentar novamente\s*</;
const RETRY_STRING = /(["'`])Tentar novamente\1/;
const RETRY_IDENTIFIER = /\bRETRY_TEXT\b/;
const RETRY_SCOPE = sourcesUnder("src").filter((path) => TS_OR_TSX.test(path));
const writesRetryLabel = (source: string) => {
  const code = withoutComments(source);
  return (
    RETRY_JSX_TEXT.test(code) ||
    RETRY_STRING.test(code) ||
    RETRY_IDENTIFIER.test(code)
  );
};

export function retryButtonFaults(
  files: readonly string[],
  source: (path: string) => string
): string[] {
  const allowed = new Set([
    RETRY_COMPONENT,
    ...RETRY_ELSEWHERE.map((entry) => entry.file),
  ]);
  return files
    .filter((path) => !allowed.has(path) && writesRetryLabel(source(path)))
    .map(
      (path) =>
        `${path}: "Tentar novamente" escrito à mão: use <RetryButton> (contorno, pequeno, sem ícone, sob a frase), nunca variant="link"`
    );
}

describe('"Tentar novamente" é o RetryButton', () => {
  it("a árvore de src foi lida e a peça está nela", () => {
    expect(RETRY_SCOPE.length).toBeGreaterThan(500);
    expect(RETRY_SCOPE).toContain(RETRY_COMPONENT);
    expect(RETRY_SCOPE).toContain("src/inventory/inventory-page.tsx");
  });

  it("nenhum .tsx de src escreve 'Tentar novamente' fora da peça e da lista", () => {
    expect(retryButtonFaults(RETRY_SCOPE, read)).toEqual([]);
  });

  it("a peça é o botão de contorno pequeno, sem ícone, com o rótulo e sem variant link", () => {
    const code = withoutComments(read(RETRY_COMPONENT));
    expect(code).toContain('size="sm"');
    expect(code).toContain('variant="outline"');
    expect(code).toContain('from "@/lib/retry-text"');
    expect(code).toContain("{RETRY_TEXT}");
    expect(writesRetryLabel(code)).toBe(true);
    expect(code).not.toContain("Icon");
    expect(code).not.toContain("link");
  });

  it("a lista é exata e ordenada: cada arquivo dela ainda escreve o texto e a razão está escrita", () => {
    const files = RETRY_ELSEWHERE.map((entry) => entry.file);
    expect(files).toEqual([...files].sort());
    for (const entry of RETRY_ELSEWHERE) {
      expect(entry.why.length, entry.file).toBeGreaterThan(20);
      expect(writesRetryLabel(read(entry.file)), entry.file).toBe(true);
    }
  });

  it.each([
    [
      '<Button onClick={retry} size="sm" type="button" variant="link">\n  Tentar novamente\n</Button>',
      1,
    ],
    [
      '<Button onClick={() => retry()} variant="link">\n  <RefreshCwIcon data-icon="inline-start" />\n  Tentar novamente\n</Button>',
      1,
    ],
    ['<Button variant="outline">Tentar novamente</Button>', 1],
    ['<Button variant="ghost">{"Tentar novamente"}</Button>', 1],
    ['<Button variant="ghost">{RETRY_TEXT}</Button>', 1],
    ["export const labels = { retry: RETRY_TEXT };", 1],
    ["<a href={url}>Tentar novamente</a>", 1],
    ['export const RETRY = "Tentar novamente";', 1],
    ["const retry = { label: 'Tentar novamente' };", 1],
    ["const label = busy ? `Tentando…` : `Tentar novamente`;", 1],
  ])("%s reprova num arquivo qualquer (controle plantado)", (text, count) => {
    expect(
      retryButtonFaults(["src/sales/sale-detail-page.tsx"], () => text)
    ).toHaveLength(count);
  });

  it("a exceção vale para o caminho exato: o mesmo nome em outra pasta reprova (controle plantado)", () => {
    const plant = '<Button variant="link">\n  Tentar novamente\n</Button>';
    expect(retryButtonFaults(["src/ui/retry-button.tsx"], () => plant)).toEqual(
      []
    );
    expect(
      retryButtonFaults(["src/legal/legal-frame.tsx"], () => plant)
    ).toEqual([]);
    expect(
      retryButtonFaults(["src/x/legal-frame.tsx"], () => plant)
    ).toHaveLength(1);
    expect(
      retryButtonFaults(["src/legal/legal-frame.tsx.bak"], () => plant)
    ).toHaveLength(1);
  });

  it.each([
    "<RetryButton onClick={retry} />",
    "<Button>Tentar novamente (seguro)</Button>",
    "{/* <Button>Tentar novamente</Button> */}",
    '// <Button variant="link">Tentar novamente</Button>',
    "<p>Regularize o plano e toque em Tentar novamente.</p>",
    'const label = "Tentar novamente (seguro)";',
    'const sentence = "Regularize o plano e toque em Tentar novamente.";',
  ])("%s passa (controle plantado)", (text) => {
    expect(
      retryButtonFaults(["src/sales/sale-detail-page.tsx"], () => text)
    ).toEqual([]);
  });
});

/**
 * The notice of a result (DESIGN.md "Foco que o código move"): the success of an action, the error of a command and
 * the "Desfazer" that goes with them are `ResultAlert` and `ResultNotice` (`ui/result-notice.tsx`). A success alert
 * (`<Alert>` with `CircleCheckIcon`) or a "Desfazer" written by hand drops the break of the typed text (a long name
 * widens the notice) and the link that goes down a line. The files below still draw the success alert by hand; the
 * list is exact, and whoever migrates one takes it out of the list in the same change.
 */
const RESULT_COMPONENT = "src/ui/result-notice.tsx";
export const RESULT_PENDING: readonly { file: string; why: string }[] = [];

const JSX_ATTRIBUTES = String.raw`(?:"[^"]*"|'[^']*'|\{[^{}]*\}|[^>"'{])*`;
const SUCCESS_VARIANT = String.raw`(?:"success"|'success'|\{\s*(?:"success"|'success'|\`success\`)\s*\})`;
const HAND_SUCCESS_ALERT = new RegExp(
  String.raw`<Alert(?![\w-])(?!${JSX_ATTRIBUTES}\bvariant=(?!${SUCCESS_VARIANT}))${JSX_ATTRIBUTES}>\s*<CircleCheckIcon\b`
);
const HAND_UNDO_TEXT = />\s*Desfazer\s*</;
const HAND_UNDO_STRING = /(["'`])Desfazer\1/;
const RESULT_SCOPE = sourcesUnder("src").filter((path) => TSX.test(path));
const writesSuccessAlert = (source: string) =>
  HAND_SUCCESS_ALERT.test(withoutComments(source));
const writesUndoLabel = (source: string) => {
  const code = withoutComments(source);
  return HAND_UNDO_TEXT.test(code) || HAND_UNDO_STRING.test(code);
};

export function handResultNoticeFaults(
  files: readonly string[],
  source: (path: string) => string
): string[] {
  const pending = new Set(RESULT_PENDING.map((entry) => entry.file));
  return files.flatMap((path) => {
    if (path === RESULT_COMPONENT) {
      return [];
    }
    const text = source(path);
    const faults: string[] = [];
    if (writesSuccessAlert(text) && !pending.has(path)) {
      faults.push(
        `${path}: aviso de sucesso escrito à mão (<Alert> com CircleCheckIcon): use <ResultAlert tone="success"> ou <ResultNotice> (ui/result-notice.tsx), que quebram o texto digitado em qualquer ponto`
      );
    }
    if (writesUndoLabel(text)) {
      faults.push(
        `${path}: "Desfazer" escrito à mão: passe onUndo ao <ResultAlert> ou <ResultNotice> (link ao lado da frase, que desce quando não cabe)`
      );
    }
    return faults;
  });
}

describe("o aviso de resultado é o ResultAlert, não um Alert escrito à mão", () => {
  it("a árvore de src foi lida e a peça está nela", () => {
    expect(RESULT_SCOPE.length).toBeGreaterThan(250);
    expect(RESULT_SCOPE).toContain(RESULT_COMPONENT);
    expect(RESULT_SCOPE).toContain("src/expenses/expenses-page.tsx");
  });

  it("nenhum .tsx de src escreve o aviso de sucesso ou o Desfazer fora da peça e da lista", () => {
    expect(handResultNoticeFaults(RESULT_SCOPE, read)).toEqual([]);
  });

  it("a peça escreve o aviso, o link e a quebra, e as telas de Produtos, Clientes, Categorias, Formas de receber e Despesas a usam", () => {
    const piece = withoutComments(read(RESULT_COMPONENT));
    expect(writesSuccessAlert(piece)).toBe(false);
    expect(piece).toContain("CircleCheckIcon");
    expect(piece).toContain("[overflow-wrap:anywhere]");
    expect(writesUndoLabel(piece)).toBe(true);
    for (const screen of [
      "src/catalog/categories-page.tsx",
      "src/catalog/products-page.tsx",
      "src/customers/customers-page.tsx",
      "src/dashboard/goals-panel.tsx",
      "src/expenses/expenses-page.tsx",
      "src/payment-profiles/payment-profiles-page.tsx",
    ]) {
      expect(read(screen), screen).toContain("@/ui/result-notice");
    }
  });

  it("a lista é exata e ordenada: cada arquivo dela ainda escreve o aviso à mão e a razão está escrita (uma lista velha deixaria passar outro)", () => {
    const files = RESULT_PENDING.map((entry) => entry.file);
    expect(files).toEqual([...files].sort());
    for (const entry of RESULT_PENDING) {
      expect(entry.why.length, entry.file).toBeGreaterThan(20);
      expect(writesSuccessAlert(read(entry.file)), entry.file).toBe(true);
    }
  });

  it.each([
    "<Alert>\n  <CircleCheckIcon aria-hidden />\n  <AlertDescription>{notice}</AlertDescription>\n</Alert>",
    '<Alert className="focus-ring" ref={ref} tabIndex={-1}>\n  <CircleCheckIcon aria-hidden="true" />\n  <AlertDescription>{text}</AlertDescription>\n</Alert>',
    '<Alert className="[&>svg]:size-4">\n  <CircleCheckIcon aria-hidden />\n  <AlertDescription>{n}</AlertDescription>\n</Alert>',
    "<Alert onClick={() => open()}>\n  <CircleCheckIcon aria-hidden />\n  <AlertDescription>{n}</AlertDescription>\n</Alert>",
    '<Alert variant="success">\n  <CircleCheckIcon aria-hidden />\n  <AlertDescription>{n}</AlertDescription>\n</Alert>',
    '<Alert className="focus-ring" variant="success" tabIndex={-1}>\n  <CircleCheckIcon aria-hidden />\n  <AlertDescription>{n}</AlertDescription>\n</Alert>',
    '<Alert variant={"success"}>\n  <CircleCheckIcon aria-hidden />\n  <AlertDescription>{n}</AlertDescription>\n</Alert>',
    "<Alert variant={`success`}>\n  <CircleCheckIcon aria-hidden />\n  <AlertDescription>{n}</AlertDescription>\n</Alert>",
    "<Alert variant={'success'}>\n  <CircleCheckIcon aria-hidden />\n  <AlertDescription>{n}</AlertDescription>\n</Alert>",
  ])(
    "o aviso de sucesso à mão reprova num arquivo qualquer (controle plantado)",
    (text) => {
      expect(
        handResultNoticeFaults(["src/sales/sale-detail-page.tsx"], () => text)
      ).toHaveLength(1);
    }
  );

  it.each([
    '<Alert variant="destructive">\n  <CircleCheckIcon aria-hidden />\n  <AlertDescription>{n}</AlertDescription>\n</Alert>',
    '<Alert variant="warning" className="x">\n  <CircleCheckIcon aria-hidden />\n  <AlertDescription>{n}</AlertDescription>\n</Alert>',
    "<Alert variant={tone}>\n  <CircleCheckIcon aria-hidden />\n  <AlertDescription>{n}</AlertDescription>\n</Alert>",
    '<Alert variant="success-soft">\n  <CircleCheckIcon aria-hidden />\n  <AlertDescription>{n}</AlertDescription>\n</Alert>',
  ])(
    "o Alert de outra variante com o ícone passa (controle plantado)",
    (text) => {
      expect(
        handResultNoticeFaults(["src/sales/sale-detail-page.tsx"], () => text)
      ).toEqual([]);
    }
  );

  it.each([
    '<Button variant="link">Desfazer</Button>',
    '<Button variant="link">\n  Desfazer\n</Button>',
    'const LABEL = "Desfazer";',
    "const label = `Desfazer`;",
  ])(
    "o Desfazer à mão reprova num arquivo qualquer (controle plantado)",
    (text) => {
      expect(
        handResultNoticeFaults(["src/sales/sale-detail-page.tsx"], () => text)
      ).toHaveLength(1);
    }
  );

  it("a exceção vale para o caminho exato: a peça passa, e com a lista vazia nenhum outro caminho passa (controle plantado)", () => {
    const plant =
      '<Alert>\n  <CircleCheckIcon aria-hidden />\n  <AlertDescription>{n}</AlertDescription>\n</Alert>\n<Button variant="link">Desfazer</Button>';
    expect(RESULT_PENDING).toEqual([]);
    expect(handResultNoticeFaults([RESULT_COMPONENT], () => plant)).toEqual([]);
    expect(
      handResultNoticeFaults(["src/home/closed-store-line.tsx"], () => plant)
    ).toHaveLength(2);
    expect(
      handResultNoticeFaults(["src/x/closed-store-line.tsx"], () => plant)
    ).toHaveLength(2);
    expect(
      handResultNoticeFaults(
        ["src/home/closed-store-line.tsx.bak"],
        () => plant
      )
    ).toHaveLength(2);
  });

  it.each([
    '<Alert variant="warning">\n  <CircleCheckIcon aria-hidden />\n  <AlertDescription>{n}</AlertDescription>\n</Alert>',
    '<ResultAlert tone="success">{notice}</ResultAlert>',
    "<ResultNotice notice={notice} onUndo={undo} regionRef={ref} />",
    "{/* <Alert><CircleCheckIcon /></Alert> */}",
    '// <Button variant="link">Desfazer</Button>',
    "<p>Toque em Desfazer para voltar.</p>",
    "<Button>Desfazer a troca</Button>",
  ])("%s passa (controle plantado)", (text) => {
    expect(
      handResultNoticeFaults(["src/sales/sale-detail-page.tsx"], () => text)
    ).toEqual([]);
  });
});

const TITLE_CLASS_FILE = "src/ui/title-class.ts";
const TITLE_CLASS_WRAP =
  /text-title[^"]*\[overflow-wrap:anywhere\][^"]*hyphens-auto/;
const HAND_TITLE = /<h1\b(?:=>|[^>])*?(?<![\w-])text-title(?![\w-])/;
const HAND_TITLE_CLASS =
  /<h1\b(?:=>|[^>])*?(?<![\w-])SCREEN_TITLE_CLASS(?![\w-])/;
const TITLE_SCOPE = sourcesUnder("src").filter((path) => TSX.test(path));

export function handTitleFaults(
  files: readonly string[],
  source: (path: string) => string
): string[] {
  return files.flatMap((path) => {
    const code = withoutComments(source(path));
    const faults: string[] = [];
    if (HAND_TITLE.test(code)) {
      faults.push(
        `${path}: <h1> com text-title escrito à mão: use <ScreenTitle> (screen-title.tsx), que leva a mesma proteção de quebra e a hifenização`
      );
    }
    if (HAND_TITLE_CLASS.test(code)) {
      faults.push(
        `${path}: <h1> com SCREEN_TITLE_CLASS escrito à mão: use <ScreenTitle> (screen-title.tsx), que decide h1 ou h2 pela aba e leva o (i) em help`
      );
    }
    return faults;
  });
}

describe("o h1 de tela usa a classe do título, não text-title escrito à mão", () => {
  it("a árvore de src foi lida e a classe está onde as telas a pegam", () => {
    expect(TITLE_SCOPE.length).toBeGreaterThan(300);
    expect(TITLE_SCOPE).toContain("src/app-shell/screen-title.tsx");
    expect(TITLE_SCOPE).toContain("src/ui-gallery/ui-gallery.tsx");
    const code = withoutComments(read(TITLE_CLASS_FILE));
    expect(code).toMatch(TITLE_CLASS_WRAP);
  });

  it("nenhum .tsx de src tem <h1> com text-title ou SCREEN_TITLE_CLASS escrito à mão", () => {
    expect(handTitleFaults(TITLE_SCOPE, read)).toEqual([]);
  });

  it.each([
    '<h1 className="text-title">Início</h1>',
    '<h1 className="flex items-center gap-2 text-title" id={titleId}>',
    '<h1 className={cn("text-title", className)}>',
    '<h1\n  className="min-w-0 text-title"\n  ref={ref}\n>',
    '<h1 onClick={() => go()} className="text-title">',
    '<h1 className="min-[47.5rem]:text-title">',
    "<h1 className={SCREEN_TITLE_CLASS}>Início</h1>",
    '<h1 className={cn(SCREEN_TITLE_CLASS, "flex gap-2")} ref={ref} tabIndex={-1}>',
    "<h1\n  className={SCREEN_TITLE_CLASS}\n  ref={ref}\n>",
    "<h1 onClick={() => go()} className={SCREEN_TITLE_CLASS}>",
  ])("%s reprova (controle plantado)", (text) => {
    expect(
      handTitleFaults(["src/home/home-page.tsx"], () => text)
    ).toHaveLength(1);
  });

  it.each([
    "<ScreenTitle>Início</ScreenTitle>",
    '<ScreenTitle className="flex gap-2" ref={ref} tabIndex={-1}>Estoque</ScreenTitle>',
    "<h1 className={H1_CLASS}>Galeria</h1>",
    '<h1 className="font-semibold text-2xl">Entrar</h1>',
    '<p className="font-medium text-title">Resultado</p>',
    '<h1 className="text-title-foreground">x</h1>',
    "<ScreenTitle>Texto com a classe text-title</ScreenTitle>",
    "<h1>Texto com SCREEN_TITLE_CLASS</h1>",
    "<p className={SCREEN_TITLE_CLASS}>x</p>",
    "{/* <h1 className={SCREEN_TITLE_CLASS}>x</h1> */}",
    '{/* <h1 className="text-title">x</h1> */}',
  ])("%s passa (controle plantado)", (text) => {
    expect(handTitleFaults(["src/home/home-page.tsx"], () => text)).toEqual([]);
  });
});

const TITLE_ELEMENT = String.raw`<(?:ScreenTitle|h1)\b`;
const FLEX_LINE_OPEN = String.raw`<div\b[^>]*\bitems-center\b[^>]*>\s*`;
const NOT_CLOSED = String.raw`(?:(?!<\/div>)[\s\S])*?`;
const TITLE_HELP_WRAP = new RegExp(
  `${FLEX_LINE_OPEN}(?:${TITLE_ELEMENT}${NOT_CLOSED}<HelpTip\\b|<HelpTip\\b${NOT_CLOSED}${TITLE_ELEMENT})`
);

export function titleHelpWrapFaults(
  files: readonly string[],
  source: (path: string) => string
): string[] {
  return files
    .filter((path) => TITLE_HELP_WRAP.test(withoutComments(source(path))))
    .map(
      (path) =>
        `${path}: título e HelpTip dentro de <div className="flex items-center gap-1"> escrito à mão: use <ScreenTitle help={<HelpTip …>}> (screen-title.tsx)`
    );
}

describe("o título com o (i) é o ScreenTitle com help, não um div escrito à mão", () => {
  it("a árvore de src foi lida e a peça está nela", () => {
    expect(TITLE_SCOPE.length).toBeGreaterThan(300);
    expect(TITLE_SCOPE).toContain("src/app-shell/screen-title.tsx");
    expect(TITLE_SCOPE).toContain("src/expenses/expenses-page.tsx");
  });

  it("nenhum .tsx de src embrulha ScreenTitle e HelpTip num div à mão", () => {
    expect(titleHelpWrapFaults(TITLE_SCOPE, read)).toEqual([]);
  });

  it("o ScreenTitle leva a prop help", () => {
    expect(withoutComments(read("src/app-shell/screen-title.tsx"))).toContain(
      "help?: ReactNode"
    );
  });

  it.each([
    '<div className="flex items-center gap-1">\n  <ScreenTitle>Despesas</ScreenTitle>\n  <HelpTip about="Despesas">Texto.</HelpTip>\n</div>',
    '<div className="flex items-center gap-1">\n  <ScreenTitle className="focus-ring" id={ID} ref={ref} tabIndex={-1}>\n    Aparelhos\n  </ScreenTitle>\n  <HelpTip about="Aparelhos">Texto.</HelpTip>\n</div>',
    '<div className="flex items-center gap-1"><h1 className={SCREEN_TITLE_CLASS}>Estoque</h1><HelpTip about="Estoque">Texto.</HelpTip></div>',
    '<div className="flex items-center gap-2"><ScreenTitle>Despesas</ScreenTitle><HelpTip about="Despesas">Texto.</HelpTip></div>',
    '<div className="flex items-center gap-1.5"><ScreenTitle>Despesas</ScreenTitle><HelpTip about="Despesas">Texto.</HelpTip></div>',
    '<div className="gap-1 flex items-center"><ScreenTitle>Despesas</ScreenTitle><HelpTip about="Despesas">Texto.</HelpTip></div>',
    '<div className="flex items-center gap-1" data-title="">\n  <ScreenTitle>Despesas</ScreenTitle>\n  <HelpTip about="Despesas">Texto.</HelpTip>\n</div>',
    '<div className="flex items-center gap-1"><HelpTip about="Despesas">Texto.</HelpTip><ScreenTitle>Despesas</ScreenTitle></div>',
  ])("%s reprova num arquivo qualquer (controle plantado)", (text) => {
    expect(
      titleHelpWrapFaults(["src/expenses/expenses-page.tsx"], () => text)
    ).toHaveLength(1);
  });

  it.each([
    '<ScreenTitle help={<HelpTip about="Despesas">Texto.</HelpTip>}>Despesas</ScreenTitle>',
    '<div className="flex items-center gap-1">\n  <CardTitle>Ticket médio</CardTitle>\n  <HelpTip about="Ticket médio">Texto.</HelpTip>\n</div>',
    '<div className="flex items-center gap-1"><ScreenTitle>Despesas</ScreenTitle></div><HelpTip about="x">Texto.</HelpTip>',
    '<div className="flex items-center gap-1"><h2 className="text-support">Ticket médio</h2><HelpTip about="Ticket médio">Texto.</HelpTip></div>',
    '<div className="flex gap-2"><ScreenTitle>Despesas</ScreenTitle><HelpTip about="x">Texto.</HelpTip></div>',
    '{/* <div className="flex items-center gap-1"><ScreenTitle>x</ScreenTitle><HelpTip about="x">Texto.</HelpTip></div> */}',
  ])("%s passa (controle plantado)", (text) => {
    expect(
      titleHelpWrapFaults(["src/expenses/expenses-page.tsx"], () => text)
    ).toEqual([]);
  });
});

const DIALOG_TAG = /<DialogContent\b/g;
const DIALOG_FORM_LAYOUT = /\blayout=(?:"form"|\{[^}]*"form")/;
const DIALOG_OWN_SIZE = /\bmax-[wh]-/;
const DIALOG_CLASS_NAME = /\bclassName=(["{])/;
const DIALOG_BARE_CLASS = /^([A-Za-z_$][\w$.]*)(?:\([\s\S]*\))?$/;
const DIALOG_PROP_END = /^[\s/>]/;

const CONST_DECLARATION =
  /\bconst\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*("[^"]*"|'[^']*'|`[^`]*`)?/g;

function dialogConstants(
  code: string,
  before = code.length
): Map<string, string> {
  const constants = new Map<string, string>();
  const declared = new Set<string>();
  for (const match of code.matchAll(CONST_DECLARATION)) {
    const name = match[1] ?? "";
    if (match.index >= before) {
      if (!(declared.has(name) || constants.has(name)) && match[2]) {
        constants.set(name, match[2]);
      }
      declared.add(name);
      continue;
    }
    declared.add(name);
    if (match[2] === undefined) {
      constants.delete(name);
    } else {
      constants.set(name, match[2]);
    }
  }
  return constants;
}

function dialogClassNameValue(tag: string): string | undefined {
  const given = DIALOG_CLASS_NAME.exec(tag);
  if (!given) {
    return;
  }
  const from = given.index + given[0].length;
  if (given[1] === '"') {
    return tag.slice(from, tag.indexOf('"', from));
  }
  let depth = 1;
  for (let at = from; at < tag.length; at += 1) {
    depth += tag[at] === "{" ? 1 : 0;
    depth -= tag[at] === "}" ? 1 : 0;
    if (depth === 0) {
      return tag.slice(from, at);
    }
  }
  return tag.slice(from);
}

export function smallDialogSizeFaults(path: string, text: string): string[] {
  const code = withoutComments(text);
  const faults: string[] = [];
  for (const open of code.matchAll(DIALOG_TAG)) {
    const constants = dialogConstants(code, open.index);
    const start = open.index + open[0].length;
    if (!DIALOG_PROP_END.test(code.slice(start, start + 1))) {
      continue;
    }
    const tag = code.slice(start, jsxTagEnd(code, start));
    if (DIALOG_FORM_LAYOUT.test(tag)) {
      continue;
    }
    const value = dialogClassNameValue(tag);
    if (value === undefined) {
      continue;
    }
    const bare = DIALOG_BARE_CLASS.exec(value.trim())?.[1];
    if (bare !== undefined && !constants.has(bare)) {
      faults.push(
        `${path}: DialogContent pequeno com className que não é texto à vista nem constante do arquivo (${bare}): a medida é a do padrão`
      );
      continue;
    }
    const names = value.match(/[A-Za-z_$][\w$]*/g) ?? [];
    const written = [value, ...names.map((name) => constants.get(name) ?? "")];
    if (written.some((part) => DIALOG_OWN_SIZE.test(part))) {
      faults.push(
        `${path}: DialogContent pequeno com largura ou altura própria (max-w-, max-h-): a medida é a do padrão, SMALL_POPUP_CLASS em src/ui/dialog-layout.ts`
      );
    }
  }
  return faults;
}

describe("o diálogo pequeno tem a medida do padrão, sem largura nem altura à mão (DESIGN.md)", () => {
  const files = sourcesUnder("src").filter((path) => TSX.test(path));
  const tags = (matcher: (tag: string) => boolean) =>
    files.flatMap((path) => {
      const code = withoutComments(read(path));
      return [...code.matchAll(DIALOG_TAG)].filter((open) =>
        matcher(
          code.slice(
            open.index + open[0].length,
            jsxTagEnd(code, open.index + open[0].length)
          )
        )
      );
    });

  it("a árvore foi lida e há diálogo pequeno e de formulário para a regra olhar", () => {
    expect(files.length).toBeGreaterThan(300);
    expect(files).toContain("src/subscription/subscription-commands.tsx");
    expect(files).toContain("src/organization/closed-store-page.tsx");
    expect(files).toContain("src/organization/closed-queue-section.tsx");
    expect(files).toContain("src/offline/runtime/device-item.tsx");
    expect(
      tags((tag) => !DIALOG_FORM_LAYOUT.test(tag)).length
    ).toBeGreaterThanOrEqual(8);
    expect(
      tags((tag) => DIALOG_FORM_LAYOUT.test(tag)).length
    ).toBeGreaterThanOrEqual(8);
  });

  it("nenhum DialogContent pequeno de src passa max-w- ou max-h-", () => {
    expect(
      files.flatMap((path) => smallDialogSizeFaults(path, read(path)))
    ).toEqual([]);
  });

  it('os dois diálogos de formulário que mudam a largura passam só pelo layout="form": sem ele a regra os reprova', () => {
    for (const path of [
      "src/catalog/product-dialog.tsx",
      "src/catalog/product-import/product-import-dialog.tsx",
    ]) {
      expect(smallDialogSizeFaults(path, read(path)), path).toEqual([]);
      const withoutLayout = read(path).replaceAll('layout="form"', "");
      expect(smallDialogSizeFaults(path, withoutLayout), path).toHaveLength(1);
    }
  });

  it.each([
    '<DialogContent className="sm:max-w-md" showCloseButton={false}>',
    '<DialogContent\n  className="max-h-[calc(100dvh-2rem)] overflow-y-auto"\n  finalFocus={ref}\n>',
    '<DialogContent className={cn("grid", "sm:max-w-md")}>',
    'const DIALOG = "overflow-y-auto sm:max-w-md";\n<DialogContent className={DIALOG} showCloseButton={false}>',
    "const DIALOG = 'max-h-[calc(100dvh-2rem)]';\n<DialogContent className={DIALOG}>",
    '<DialogContent finalFocus={() => ref.current} className="md:max-w-lg">',
    '<DialogContent className={open ? "max-w-sm" : undefined}>',
    "<DialogContent className={SIZE} showCloseButton={false}>",
    "<DialogContent className={dialogSize()} showCloseButton={false}>",
    "<DialogContent className={sizes.small}>",
  ])("%s reprova (controle plantado)", (text) => {
    expect(smallDialogSizeFaults("src/x.tsx", text)).toHaveLength(1);
  });

  it("a crase dentro das chaves de um modelo não faz a tag engolir o diálogo de formulário que vem depois", () => {
    const text = [
      "<DialogContent className={`p-4 $",
      '{"`"} max-w-md`}>x</DialogContent>\n',
      '<DialogContent layout="form">y</DialogContent>',
    ].join("");
    expect(smallDialogSizeFaults("src/x.tsx", text)).toHaveLength(1);
  });

  it.each([
    "const DIALOG = `overflow-y-auto sm:max-w-md`;\n<DialogContent className={DIALOG} showCloseButton={false}>",
    `<DialogContent className={\`p-4 ${DOLLAR}{open > 1 ? "x" : "y"} max-w-md\`} showCloseButton={false}>`,
    `const DIALOG = \`p-4\`;\n<DialogContent className={\`${DOLLAR}{DIALOG} max-w-md\`}>`,
  ])(
    "%s reprova com a constante ou o modelo em crase (controle plantado)",
    (text) => {
      expect(smallDialogSizeFaults("src/x.tsx", text)).toHaveLength(1);
    }
  );

  it("a constante em crase sem largura própria passa", () => {
    expect(
      smallDialogSizeFaults(
        "src/x.tsx",
        "const DIALOG = `overflow-y-auto gap-3`;\n<DialogContent className={DIALOG}>"
      )
    ).toEqual([]);
  });

  it("cada DialogContent lê a constante do próprio componente, a mais próxima declarada antes dele", () => {
    const sized =
      'function Sized() {\n  const CLS = "sm:max-w-md";\n  return <DialogContent className={CLS}>x</DialogContent>;\n}\n';
    const plain =
      'function Plain() {\n  const CLS = "gap-3";\n  return <DialogContent className={CLS}>y</DialogContent>;\n}\n';
    expect(smallDialogSizeFaults("src/x.tsx", sized + plain)).toHaveLength(1);
    expect(smallDialogSizeFaults("src/x.tsx", plain + sized)).toHaveLength(1);
    expect(smallDialogSizeFaults("src/x.tsx", plain + plain)).toEqual([]);
  });

  it("a constante declarada depois da tag, no fim do módulo, ainda é lida", () => {
    const text =
      'function Sized() {\n  return <DialogContent className={CLS}>x</DialogContent>;\n}\nconst CLS = "sm:max-w-md";';
    const faults = smallDialogSizeFaults("src/x.tsx", text);
    expect(faults).toHaveLength(1);
    expect(faults[0]).toContain("largura ou altura própria");
  });

  it("a constante que deixa de ser texto à vista não herda a anterior", () => {
    const text =
      'const CLS = "sm:max-w-md";\nconst CLS2 = 1;\nfunction B() {\n  const CLS = size();\n  return <DialogContent className={CLS}>y</DialogContent>;\n}';
    const faults = smallDialogSizeFaults("src/x.tsx", text);
    expect(faults).toHaveLength(1);
    expect(faults[0]).toContain("não é texto à vista nem constante do arquivo");
  });

  it.each([
    '<DialogContent className="md:max-w-[36rem]" layout="form">',
    '<DialogContent className={product ? undefined : "md:max-w-[36rem]"} layout="form">',
    '<DialogContent layout="form" className="md:max-w-[40rem]">',
    "<DialogContent finalFocus={finalFocus} showCloseButton={false}>",
    '<DialogContent className="gap-3" showCloseButton={false}>',
    '<DialogContentX className="sm:max-w-md">',
    '// <DialogContent className="sm:max-w-md">',
    '<div className="sm:max-w-md"><DialogContent showCloseButton={false}>',
  ])("%s passa (controle plantado)", (text) => {
    expect(smallDialogSizeFaults("src/x.tsx", text)).toEqual([]);
  });
});

const SEARCH_TAG = /<SearchField\b/g;
const SEARCH_WIDTH = /(?<![\w:-])md:max-w-sm(?![\w-])/;
const SEARCH_ANY_WIDTH = /max-w-/g;
const SEARCH_GALLERY = "src/ui-gallery/ui-gallery.tsx";
const SEARCH_LISTS = [
  "src/catalog/products-page-parts.tsx",
  "src/customers/customers-page-parts.tsx",
  "src/inventory/inventory-page.tsx",
];
const SEARCH_SCOPE = sourcesUnder("src").filter(
  (path) => TSX.test(path) && path !== SEARCH_GALLERY
);

export function searchWidthFaults(path: string, text: string): string[] {
  const code = withoutComments(text);
  const faults: string[] = [];
  for (const open of code.matchAll(SEARCH_TAG)) {
    const start = open.index + open[0].length;
    const value = dialogClassNameValue(
      code.slice(start, jsxTagEnd(code, start))
    );
    const widths = value?.match(SEARCH_ANY_WIDTH) ?? [];
    if (
      value === undefined ||
      !SEARCH_WIDTH.test(value) ||
      widths.length !== 1
    ) {
      faults.push(
        `${path}: SearchField sem a largura da lista (md:max-w-sm, 24 rem, 384 px) escrita à vista na className e sem outro max-w-: as listas usam md:max-w-sm; a única exceção é a busca com fill na largura do painel do Catálogo público (ProductSearch, DESIGN.md)`
      );
    }
  }
  return faults;
}

describe("a busca das listas usa md:max-w-sm, 384 px; só o fill do Catálogo público ocupa o painel (DESIGN.md)", () => {
  const withSearch = SEARCH_SCOPE.filter((path) =>
    withoutComments(read(path)).includes("<SearchField")
  );

  it("a árvore foi lida e as únicas telas com SearchField são as três listas", () => {
    expect(SEARCH_SCOPE.length).toBeGreaterThan(300);
    expect(SEARCH_SCOPE).toContain("src/ui/search-field.tsx");
    expect(
      withSearch,
      "lista nova com busca: some-a a SEARCH_LISTS e use md:max-w-sm"
    ).toEqual(SEARCH_LISTS);
  });

  it("todo SearchField de tela leva md:max-w-sm", () => {
    expect(
      SEARCH_SCOPE.flatMap((path) => searchWidthFaults(path, read(path)))
    ).toEqual([]);
  });

  it("a exceção da galeria é viva e exata: o SearchField dela, sem largura, reprovaria no escopo", () => {
    expect(
      searchWidthFaults(SEARCH_GALLERY, read(SEARCH_GALLERY))
    ).toHaveLength(1);
  });

  it.each([
    '<SearchField className="min-w-0 flex-1 md:max-w-md" label="x" />',
    '<SearchField className="md:max-w-md" label="x" />',
    '<SearchField className="md:max-w-sm md:max-w-md" label="x" />',
    '<SearchField className="md:max-w-sm sm:max-w-lg" label="x" />',
    '<SearchField className="md:max-w-sm-x" label="x" />',
    '<SearchField className="min-[48rem]:md:max-w-sm" label="x" />',
    '<SearchField label="x" />',
    '<SearchField className={WIDTH} label="x" />',
    '<SearchField label="x" className="md:max-w-[28rem]" />',
    '<SearchField className={`md:max-w-md`} label="x" />',
    `<SearchField className={\`md:max-w-sm ${DOLLAR}{open > 1 ? "max-w-xs" : "x"}\`} label="x" />`,
    `<SearchField className={\`md:max-w-sm ${DOLLAR}{"\`"} x\`} label="x" /><SearchField label="y" />`,
  ])("%s reprova (controle plantado)", (text) => {
    expect(searchWidthFaults("src/x.tsx", text)).toHaveLength(1);
  });

  it.each([
    '<SearchField className="md:max-w-sm" label="x" />',
    '<SearchField className="min-w-0 flex-1 basis-[calc(100%-7rem)] md:max-w-sm" label="x" />',
    '<SearchField label="x" className={cn("flex-1", "md:max-w-sm")} />',
    '// <SearchField className="md:max-w-md" />',
    '<SearchFieldX className="md:max-w-md" />',
    '<SearchField className={`md:max-w-sm`} label="x" />',
    `<SearchField className={\`flex-1 md:max-w-sm ${DOLLAR}{open > 1 ? "x" : "y"}\`} label="x" />`,
  ])("%s passa (controle plantado)", (text) => {
    expect(searchWidthFaults("src/x.tsx", text)).toEqual([]);
  });
});

/**
 * O aviso com texto e botão (DESIGN.md "Tentar novamente é o `RetryButton`"): a `AlertDescription` em `grid` (ou com o atributo
 * `stacked`, que a peça traduz nessa mesma classe com o reset do `<p>`; nele só se confere que a `className` não acrescenta
 * outro `gap-`, que o `twMerge` deixaria valer) que traz um
 * `Button` ou `RetryButton` escreve `grid justify-items-start gap-2`, o espaço do aviso. Outro `gap-` (12 px) ou
 * nenhum (botão colado à frase) faz o mesmo aviso ter medidas diferentes de uma tela para outra. Só olha quem tem
 * botão: o aviso de frase e lista (`grid gap-2`) não entra. Com `<p>` na descrição, a classe
 * `[&_p:not(:last-child)]:mb-0` (ou `mb-0!` no próprio `<p>`) tira o `mb-4` que a peça dá ao parágrafo que não é o último,
 * senão a margem soma com o `gap-2`; `mb-0` sem `!` perde na especificidade. Todo `<p>` conta, também o último: o falso
 * positivo é aceito, a árvore não tem caso assim. O espaço entre dois botões é de `flex flex-wrap gap-3`
 * e fica numa linha própria, dentro da descrição. Uma `className` que não é texto à vista (`cn(…)`, condicional,
 * modelo) é lida pelos textos que ela contém.
 */
const ALERT_DESCRIPTION =
  /<AlertDescription\b((?:[^>"{}]|"[^"]*"|\{(?:[^{}]|\{[^{}]*\})*\})*)>([\s\S]*?)<\/AlertDescription>/g;
const ALERT_DESCRIPTION_OPEN = /<AlertDescription\b/g;
const NOTICE_BUTTON = /<(?:Button|RetryButton)\b/;
const CLASS_NAME_ATTR = /\bclassName=([\s\S]*)/;
const STRING_LITERAL = /"([^"]*)"|'([^']*)'|`([^`]*)`/g;
const WHITESPACE = /\s+/;
const NOTICE_PARAGRAPH = /<p(?:\s[^>]*)?>/g;
const PARAGRAPH_OWN_RESET = /["'`\s]mb-0!/;
const DESCRIPTION_PARAGRAPH_RESET = /^\[&_p(?::not\(:last-child\))?\]:mb-0!?$/;
const ATTR_VALUES = /"[^"]*"|'[^']*'|\{(?:[^{}]|\{[^{}]*\})*\}/g;
const STACKED_ATTR = /(?:^|\s)stacked(?=\s|$)/;
const GAP_CLASS = /^(?:[a-z0-9-]+:)*-?gap(?:-[xy])?-/;

function noticeClasses(attrs: string): string[] {
  const rest = CLASS_NAME_ATTR.exec(attrs)?.[1] ?? "";
  return [...rest.matchAll(STRING_LITERAL)].flatMap((literal) =>
    (literal[1] ?? literal[2] ?? literal[3] ?? "")
      .split(WHITESPACE)
      .filter(Boolean)
  );
}

function hasStackedAttr(attrs: string): boolean {
  return STACKED_ATTR.test(attrs.replace(ATTR_VALUES, " "));
}

function isGridNotice(attrs: string): boolean {
  return hasStackedAttr(attrs) || noticeClasses(attrs).includes("grid");
}

const RESULT_ALERT_OPEN = /<ResultAlert\b/g;
const STACKED_SLOT_OPEN = /\sstacked=$/;

/** What sits between the braces of `stacked={…}` on the `<ResultAlert` whose attributes start at `from`; null without the prop. */
function resultAlertStacked(text: string, from: number): string | null {
  let depth = 0;
  let quote = "";
  let slot = -1;
  let tag = "";
  for (let index = from; index < text.length; index += 1) {
    const char = text.charAt(index);
    if (quote) {
      quote = char === quote ? "" : quote;
    } else if (char === '"' || char === "'" || char === "`") {
      quote = char;
    } else if (char === "{") {
      depth += 1;
      if (depth === 1 && STACKED_SLOT_OPEN.test(tag)) {
        slot = index + 1;
      }
    } else if (char === "}") {
      depth -= 1;
      if (depth === 0 && slot >= 0) {
        return text.slice(slot, index);
      }
    } else if (depth === 0 && char === ">") {
      return null;
    }
    tag += char;
  }
  return null;
}

/** The `<ResultAlert` notices whose `stacked` slot holds a button: the ones that carry "Tentar agora" or "Tentar de novo" under the sentence. */
export function resultAlertsWithButton(text: string): number {
  const clean = withoutComments(text);
  return [...clean.matchAll(RESULT_ALERT_OPEN)].filter((match) => {
    const slot = resultAlertStacked(
      clean,
      (match.index ?? 0) + match[0].length
    );
    return slot !== null && NOTICE_BUTTON.test(slot);
  }).length;
}

export function noticeButtonGapFaults(path: string, text: string): string[] {
  const faults: string[] = [];
  for (const notice of withoutComments(text).matchAll(ALERT_DESCRIPTION)) {
    const classes = noticeClasses(notice[1] ?? "");
    const body = notice[2] ?? "";
    if (!(isGridNotice(notice[1] ?? "") && NOTICE_BUTTON.test(body))) {
      continue;
    }
    if (hasStackedAttr(notice[1] ?? "")) {
      const ownGap = classes.filter(
        (name) => GAP_CLASS.test(name) && name !== "gap-2"
      );
      if (ownGap.length > 0) {
        faults.push(
          `${path}: AlertDescription stacked com "${ownGap.join(" ")}" na className: a peça já dá grid justify-items-start gap-2 e um gap de fora muda o espaço do aviso`
        );
      }
      continue;
    }
    if (
      !(classes.includes("justify-items-start") && classes.includes("gap-2"))
    ) {
      faults.push(
        `${path}: AlertDescription com botão e grid sem "grid justify-items-start gap-2" (${classes.join(" ")}): o aviso com botão tem o espaço de 8 px da peça`
      );
      continue;
    }
    const paragraphs = body.match(NOTICE_PARAGRAPH) ?? [];
    if (
      paragraphs.some((tag) => !PARAGRAPH_OWN_RESET.test(tag)) &&
      !classes.some(
        (name) =>
          DESCRIPTION_PARAGRAPH_RESET.test(name) &&
          (name.includes(":not(:last-child)") || name.endsWith("!"))
      )
    ) {
      faults.push(
        `${path}: AlertDescription com botão e <p> sem "[&_p:not(:last-child)]:mb-0" (${classes.join(" ")}): a peça dá mb-4 ao <p> que não é o último e a margem soma com o gap-2, o botão sai a 24 px da frase e não a 8 px`
      );
    }
  }
  return faults;
}

describe("o aviso em grid com botão é grid justify-items-start gap-2 e o p sem margem (DESIGN.md)", () => {
  const files = sourcesUnder("src").filter((path) => TSX.test(path));
  const notices = files.flatMap((path) =>
    [...withoutComments(read(path)).matchAll(ALERT_DESCRIPTION)].map(
      (notice) => ({ attrs: notice[1] ?? "", body: notice[2] ?? "", path })
    )
  );

  it("a árvore foi lida e há aviso com botão para a regra olhar", () => {
    expect(files.length).toBeGreaterThan(300);
    const withButton = notices.filter(
      ({ body, attrs }) => NOTICE_BUTTON.test(body) && isGridNotice(attrs)
    );
    expect(withButton.length).toBeGreaterThanOrEqual(13);
    const resultAlertPaths = files.filter(
      (path) => resultAlertsWithButton(read(path)) > 0
    );
    expect(
      withButton.length +
        files.reduce(
          (total, path) => total + resultAlertsWithButton(read(path)),
          0
        )
    ).toBeGreaterThanOrEqual(15);
    expect(resultAlertPaths).toEqual(
      expect.arrayContaining([
        "src/app-shell/connection-required-notice.tsx",
        "src/app-shell/offline-notice.tsx",
      ])
    );
    expect(withButton.map(({ path }) => path)).toEqual(
      expect.arrayContaining([
        "src/catalog/product-media-panel.tsx",
        "src/inventory/stock-panel-fields.tsx",
        "src/organization/closed-refresh-notice.tsx",
        "src/inventory/stock-command-panel.tsx",
        "src/sales/operation-failure-notice.tsx",
      ])
    );
  });

  it("o botão no stacked do ResultAlert conta; sem botão, sem stacked ou em comentário não", () => {
    const withIt =
      '<ResultAlert id="a" stacked={tryNow ? (<Button onClick={f}>{x ? "a" : "b"}</Button>) : undefined} tone="offline">Frase.</ResultAlert>';
    expect(resultAlertsWithButton(withIt)).toBe(1);
    expect(
      resultAlertsWithButton(
        '<ResultAlert stacked={<span>Frase</span>} tone="offline">Frase.</ResultAlert>'
      )
    ).toBe(0);
    expect(
      resultAlertsWithButton('<ResultAlert tone="offline">Frase.</ResultAlert>')
    ).toBe(0);
    expect(
      resultAlertsWithButton(
        '<ResultAlert tone="offline">Frase.<Button>x</Button></ResultAlert>'
      )
    ).toBe(0);
    expect(resultAlertsWithButton(`{/* ${withIt} */}`)).toBe(0);
  });

  it("toda abertura de AlertDescription em src é lida pela regra (nenhuma some por causa da sintaxe)", () => {
    const opened = files.reduce(
      (total, path) =>
        total +
        (withoutComments(read(path)).match(ALERT_DESCRIPTION_OPEN) ?? [])
          .length,
      0
    );
    expect(notices.length).toBe(opened);
  });

  it("nenhum aviso de src com botão escreve outro espaço", () => {
    expect(
      files.flatMap((path) => noticeButtonGapFaults(path, read(path)))
    ).toEqual([]);
  });

  it("a frase com lista, sem botão, segue passando", () => {
    for (const path of [
      "src/offline/attention-panel.tsx",
      "src/sales/sale-detail-page.tsx",
    ]) {
      expect(noticeButtonGapFaults(path, read(path)), path).toEqual([]);
    }
  });

  it.each([
    '<AlertDescription className="grid justify-items-start gap-3"><p>x</p><Button>Ok</Button></AlertDescription>',
    '<AlertDescription className="grid gap-3"><span>x</span><Button className="w-fit">Ok</Button></AlertDescription>',
    '<AlertDescription className="grid justify-items-start"><p>x</p><Button size="sm">Ok</Button></AlertDescription>',
    '<AlertDescription className="grid justify-items-start gap-3"><p>x</p><div className="flex gap-3"><Button>Sim</Button></div></AlertDescription>',
    '<AlertDescription className="grid gap-2 [&_p]:mb-0"><p>x</p><RetryButton onRetry={retry} /></AlertDescription>',
    '<AlertDescription className={cn("grid gap-3", open && "mb-2")}><p>x</p><Button>Ok</Button></AlertDescription>',
    '<AlertDescription className={"grid gap-3 " + extra}><p>x</p><Button>Ok</Button></AlertDescription>',
    '<AlertDescription className={busy ? "grid gap-3" : "grid"}><p>x</p><Button>Ok</Button></AlertDescription>',
    '<AlertDescription className="grid justify-items-start gap-2"><p>x</p><Button>Ok</Button></AlertDescription>',
    '<AlertDescription className="grid justify-items-start gap-2"><p>x</p><p>y</p><div className="flex flex-wrap gap-3"><Button>Sim</Button></div></AlertDescription>',
    '<AlertDescription className="grid justify-items-start gap-2"><p className="mb-0!">x</p><p>y</p><Button>Ok</Button></AlertDescription>',
    '<AlertDescription className="grid justify-items-start gap-2"><p className="mb-0">x</p><Button>Ok</Button></AlertDescription>',
    '<AlertDescription className="grid justify-items-start gap-2 [&_p]:mb-0"><p>x</p><Button>Ok</Button></AlertDescription>',
    '<AlertDescription className="grid justify-items-start gap-2 [&_p:not(:last-child)]:mb-0.5"><p>x</p><Button>Ok</Button></AlertDescription>',
    '<AlertDescription className="grid justify-items-start gap-2 md:[&_p:not(:last-child)]:mb-0"><p>x</p><Button>Ok</Button></AlertDescription>',
    '<AlertDescription stacked className="gap-4"><p>x</p><Button>Ok</Button></AlertDescription>',
    '<AlertDescription className={cn("md:gap-x-4", extra)} stacked><p>x</p><RetryButton /></AlertDescription>',
  ])("%s reprova (controle plantado)", (text) => {
    expect(noticeButtonGapFaults("src/x.tsx", text)).toHaveLength(1);
  });

  it.each([
    '<AlertDescription className="grid justify-items-start gap-2 [&_p:not(:last-child)]:mb-0"><p>x</p><Button>Ok</Button></AlertDescription>',
    '<AlertDescription className="grid justify-items-start gap-2"><span>x</span><Button>Ok</Button></AlertDescription>',
    '<AlertDescription className="grid justify-items-start gap-2"><p className="mb-0!">x</p><Button>Ok</Button></AlertDescription>',
    '<AlertDescription className="grid min-w-0 justify-items-start gap-2 [&_p]:mb-0!"><p>x</p><RetryButton /></AlertDescription>',
    '<AlertDescription className="grid gap-2"><p>x</p><ul><li>y</li></ul></AlertDescription>',
    '<AlertDescription className={cn("grid justify-items-start gap-2 [&_p:not(:last-child)]:mb-0", extra)}><p>x</p><Button>Ok</Button></AlertDescription>',
    '<AlertDescription className="grid gap-3"><p>texto legal</p></AlertDescription>',
    "<AlertDescription><p>x</p><Button>Ok</Button></AlertDescription>",
    '// <AlertDescription className="grid gap-3"><Button>Ok</Button></AlertDescription>',
    "<AlertDescription stacked><p>x</p><Button>Ok</Button></AlertDescription>",
    '<AlertDescription stacked className="min-w-0"><p>x</p><RetryButton /></AlertDescription>',
    '<AlertDescription stacked className="gap-2"><p>x</p><Button>Ok</Button></AlertDescription>',
    '<AlertDescription className="gap-4 stacked-not"><p>x</p><Button>Ok</Button></AlertDescription>',
  ])("%s passa (controle plantado)", (text) => {
    expect(noticeButtonGapFaults("src/x.tsx", text)).toEqual([]);
  });
});

describe("o limite do reconhecimento de stacked no aviso com botão", () => {
  it("o atributo stacked simples é reconhecido, escrito antes ou depois da className", () => {
    expect(hasStackedAttr('stacked className="min-w-0"')).toBe(true);
    expect(hasStackedAttr('className="min-w-0" stacked')).toBe(true);
    expect(
      noticeButtonGapFaults(
        "src/x.tsx",
        '<AlertDescription stacked className="gap-4"><p>x</p><Button>Ok</Button></AlertDescription>'
      )
    ).toHaveLength(1);
  });

  it.each([
    'stacked={true} className="min-w-0"',
    "stacked={busy}",
    'className="stacked"',
    'className="min-w-0 stacked"',
    "className={cn('stacked', extra)}",
  ])("%s não é lido como stacked", (attrs) => {
    expect(hasStackedAttr(attrs)).toBe(false);
  });

  it.each([
    '<AlertDescription stacked={true} className="gap-4"><p>x</p><Button>Ok</Button></AlertDescription>',
    '<AlertDescription stacked={busy} className="gap-4"><p>x</p><RetryButton /></AlertDescription>',
    '<AlertDescription className="stacked gap-4"><p>x</p><Button>Ok</Button></AlertDescription>',
  ])("%s fica fora da regra (limite conhecido)", (text) => {
    expect(noticeButtonGapFaults("src/x.tsx", text)).toEqual([]);
  });

  it('className="grid stacked" cai na regra do grid escrito à mão, não na do stacked', () => {
    const faults = noticeButtonGapFaults(
      "src/x.tsx",
      '<AlertDescription className="grid stacked"><p>x</p><Button>Ok</Button></AlertDescription>'
    );
    expect(faults).toHaveLength(1);
    expect(faults[0]).toContain('sem "grid justify-items-start gap-2"');
    expect(faults[0]).not.toContain("AlertDescription stacked com");
  });
});

/**
 * O aviso em linha (DESIGN.md "Tentar novamente é o `RetryButton`"): a `AlertDescription` em `flex` (ou `inline-flex`)
 * só traz botão `variant="link"`, a ação que fecha a frase (Desfazer, Cadastrar outro). Botão de contorno, o
 * `RetryButton` e o padrão ficam sob a frase, num aviso `grid justify-items-start gap-2`. O botão sem `variant` literal
 * (`variant={…}`) também reprova: a regra não adivinha o valor, e a tag que ela não consegue ler (chaves demais)
 * reprova em vez de passar. Lê `flex` escrito como texto na `className` ou em `className={NOME}` com `const NOME = "…"`
 * declarada antes da tag (a mais próxima: cada componente lê a sua; sem nenhuma antes, vale a primeira depois, que um módulo carrega antes de a função rodar), só quando a constante é um literal simples; a constante importada de outro arquivo e a que vem de `cn(…)`
 * ou de objeto não são lidas; o botão dentro de outra peça
 * (`UndoButton`) fica fora, e o dele é `link` na própria peça.
 */
const NOTICE_BUTTON_TAG =
  /<(Button|RetryButton)\b((?:[^>"{}]|"[^"]*"|\{(?:[^{}]|\{[^{}]*\})*\})*)>/g;
const NOTICE_BUTTON_OPEN = /<(?:Button|RetryButton)\b/g;
const LINK_VARIANT = /\bvariant="link"/;

const CLASS_NAME_CONSTANT = /\bclassName=\{\s*([A-Za-z_$][\w$]*)\s*\}/;

function noticeClassesWithConstant(
  attrs: string,
  constants: ReadonlyMap<string, string>
): string[] {
  const named = CLASS_NAME_CONSTANT.exec(attrs)?.[1];
  const value = named === undefined ? undefined : constants.get(named);
  return value === undefined
    ? noticeClasses(attrs)
    : noticeClasses(`className=${value}`);
}

export function inlineNoticeButtonFaults(path: string, text: string): string[] {
  const faults: string[] = [];
  const code = withoutComments(text);
  for (const notice of code.matchAll(ALERT_DESCRIPTION)) {
    const classes = noticeClassesWithConstant(
      notice[1] ?? "",
      dialogConstants(code, notice.index)
    );
    if (!(classes.includes("flex") || classes.includes("inline-flex"))) {
      continue;
    }
    const body = notice[2] ?? "";
    const opened = (body.match(NOTICE_BUTTON_OPEN) ?? []).length;
    const buttons = [...body.matchAll(NOTICE_BUTTON_TAG)];
    if (opened !== buttons.length) {
      faults.push(
        `${path}: AlertDescription em flex com um <Button> ou <RetryButton> que a regra não consegue ler (chaves demais na tag): escreva o aviso em grid`
      );
    }
    for (const button of buttons) {
      if (button[1] === "Button" && LINK_VARIANT.test(button[2] ?? "")) {
        continue;
      }
      faults.push(
        `${path}: AlertDescription em flex com <${button[1]}> que não é variant="link": só a ação em link fica na linha da frase; botão de contorno e "Atualizar" ficam sob a frase, em "grid justify-items-start gap-2"`
      );
    }
  }
  return faults;
}

describe("o aviso em linha (flex) só traz botão em link (DESIGN.md)", () => {
  const files = sourcesUnder("src").filter((path) => TSX.test(path));

  it("nenhum aviso de src em flex traz botão de contorno ou RetryButton", () => {
    expect(
      files.flatMap((path) => inlineNoticeButtonFaults(path, read(path)))
    ).toEqual([]);
  });

  it.each([
    '<AlertDescription className="flex flex-wrap items-center gap-x-3"><p>x</p><Button size="sm" variant="outline">Ok</Button></AlertDescription>',
    '<AlertDescription className="flex items-center gap-3">x<Button size="sm">Ok</Button></AlertDescription>',
    '<AlertDescription className="inline-flex">x<RetryButton onRetry={retry} /></AlertDescription>',
    '<AlertDescription className={cn(open && "flex gap-3")}>x<Button variant={tone}>Ok</Button></AlertDescription>',
    '<AlertDescription className={ready ? "flex gap-3" : undefined}>x<Button onClick={() => go()} variant="outline">Ok</Button></AlertDescription>',
    '<AlertDescription className="flex gap-3">x<Button variant="link">Desfazer</Button><Button variant="outline">Ok</Button></AlertDescription>',
    '<AlertDescription className="flex gap-3">x<Button onClick={() => { go({ a: { b: 1 } }); }} variant="link">Ok</Button></AlertDescription>',
    'const CLS = "flex items-center gap-3";\n<AlertDescription className={CLS}>x<Button variant="outline">Ok</Button></AlertDescription>',
    "const CLS = 'inline-flex gap-3';\n<AlertDescription className={ CLS }>x<RetryButton onRetry={retry} /></AlertDescription>",
    'const CLS = `flex items-center gap-3`;\n<AlertDescription className={CLS}>x<Button variant="outline">Ok</Button></AlertDescription>',
    `<AlertDescription className={\`flex items-center ${DOLLAR}{a > b ? "gap-3" : "gap-2"}\`}>x<Button variant="outline">Ok</Button></AlertDescription>`,
  ])("%s reprova (controle plantado)", (text) => {
    expect(inlineNoticeButtonFaults("src/x.tsx", text)).toHaveLength(1);
  });

  it.each([
    '<AlertDescription className="flex flex-wrap items-center gap-x-3">x<Button size="sm" type="button" variant="link">Desfazer</Button></AlertDescription>',
    '<AlertDescription className={ready ? "flex gap-3" : undefined}>x<Button onClick={() => go()} variant="link">Ok</Button></AlertDescription>',
    '<AlertDescription className="flex gap-3">x<UndoButton onUndo={undo} /></AlertDescription>',
    '<AlertDescription className="grid justify-items-start gap-2">x<Button variant="outline">Ok</Button></AlertDescription>',
    '<AlertDescription className="flex gap-3">só a frase</AlertDescription>',
    '<AlertDescription>x<Button variant="outline">Ok</Button></AlertDescription>',
    '// <AlertDescription className="flex gap-3"><Button variant="outline">Ok</Button></AlertDescription>',
    'const CLS = "flex items-center gap-3";\n<AlertDescription className={CLS}>x<Button variant="link">Desfazer</Button></AlertDescription>',
    'const CLS = "grid justify-items-start gap-2";\n<AlertDescription className={CLS}>x<Button variant="outline">Ok</Button></AlertDescription>',
    '<AlertDescription className={CLS}>x<Button variant="outline">Ok</Button></AlertDescription>',
    'const CLS = `grid justify-items-start gap-2`;\n<AlertDescription className={CLS}>x<Button variant="outline">Ok</Button></AlertDescription>',
  ])("%s passa (controle plantado)", (text) => {
    expect(inlineNoticeButtonFaults("src/x.tsx", text)).toEqual([]);
  });

  describe("cada aviso lê a constante do próprio componente, a mais próxima declarada antes dele", () => {
    const component = (name: string, classes: string, button: string) =>
      `function ${name}() {\n  const CLS = "${classes}";\n  return <AlertDescription className={CLS}>x${button}</AlertDescription>;\n}\n`;
    const flex = component(
      "Inline",
      "flex items-center gap-3",
      '<Button variant="outline">Ok</Button>'
    );
    const grid = component(
      "Stacked",
      "grid justify-items-start gap-2",
      "<RetryButton onRetry={retry} />"
    );

    it.each([
      ["flex antes de grid", flex + grid],
      ["grid antes de flex", grid + flex],
    ])("%s: reprova só a tag do flex", (_name, text) => {
      const faults = inlineNoticeButtonFaults("src/x.tsx", text);
      expect(faults).toHaveLength(1);
      expect(faults[0]).toContain(`<Button> que não é variant="link"`);
      expect(faults[0]).not.toContain("<RetryButton>");
    });

    it("a constante declarada depois do aviso, no fim do módulo, ainda é lida", () => {
      const text =
        'function Inline() {\n  return <AlertDescription className={CLS}>x<Button variant="outline">Ok</Button></AlertDescription>;\n}\nconst CLS = "flex gap-3";';
      expect(inlineNoticeButtonFaults("src/x.tsx", text)).toHaveLength(1);
    });

    it("duas constantes em grid passam e duas em flex reprovam as duas tags", () => {
      expect(inlineNoticeButtonFaults("src/x.tsx", grid + grid)).toEqual([]);
      expect(inlineNoticeButtonFaults("src/x.tsx", flex + flex)).toHaveLength(
        2
      );
    });

    it("a constante que deixa de ser texto simples não herda a anterior", () => {
      const text = `${flex}function Third() {\n  const CLS = cn("flex");\n  return <AlertDescription className={CLS}>x<Button variant="outline">Ok</Button></AlertDescription>;\n}\n`;
      expect(inlineNoticeButtonFaults("src/x.tsx", text)).toHaveLength(1);
    });
  });
});

const ROW_MENU_COMPONENT = "src/ui/row-menu.tsx";
const HAND_ROW_MENU_LABEL = /aria-label=\{?\s*["'`]Mais ações para/;
const ELLIPSIS_ICON = /from\s+["']lucide-react\/dist\/esm\/icons\/ellipsis["']/;
const MENU_TRIGGER = /\bDropdownMenuTrigger\b/;
const handRowMenu = (code: string) =>
  HAND_ROW_MENU_LABEL.test(code) ||
  (ELLIPSIS_ICON.test(code) && MENU_TRIGGER.test(code));
const ROW_MENU_SCOPE = sourcesUnder("src").filter((path) => TSX.test(path));

export function handRowMenuFaults(
  files: readonly string[],
  source: (path: string) => string
): string[] {
  return files
    .filter(
      (path) =>
        path !== ROW_MENU_COMPONENT &&
        handRowMenu(withoutComments(source(path)))
    )
    .map(
      (path) =>
        `${path}: gatilho "…" do menu da linha escrito à mão (rótulo "Mais ações para" ou ícone ellipsis num DropdownMenuTrigger): use <RowMenu label={...}> (ui/row-menu.tsx), que leva o botão, o ícone e o menu alinhado ao fim`
    );
}

describe('o menu "…" da linha é o RowMenu, não o gatilho escrito à mão', () => {
  it("a árvore de src foi lida e a peça e as cinco telas estão nela", () => {
    expect(ROW_MENU_SCOPE.length).toBeGreaterThan(300);
    for (const path of [
      ROW_MENU_COMPONENT,
      "src/catalog/category-list.tsx",
      "src/catalog/product-list.tsx",
      "src/customers/customer-list.tsx",
      "src/expenses/expense-list.tsx",
      "src/payment-profiles/payment-profile-list.tsx",
    ]) {
      expect(ROW_MENU_SCOPE).toContain(path);
    }
  });

  it("nenhum .tsx de src escreve o aria-label do gatilho fora da peça", () => {
    expect(handRowMenuFaults(ROW_MENU_SCOPE, read)).toEqual([]);
  });

  it("a peça escreve o rótulo pela prop label e as cinco telas a usam", () => {
    const piece = withoutComments(read(ROW_MENU_COMPONENT));
    expect(piece).toContain("aria-label={label}");
    for (const path of [
      "src/catalog/category-list.tsx",
      "src/catalog/product-list.tsx",
      "src/customers/customer-list.tsx",
      "src/expenses/expense-list.tsx",
      "src/payment-profiles/payment-profile-list.tsx",
    ]) {
      expect(withoutComments(read(path)), path).toContain("<RowMenu");
    }
  });

  it.each([
    '<Button aria-label={`Mais ações para item`} size="icon" variant="ghost" />',
    '<Button aria-label={"Mais ações para " + item.name} size="icon" />',
    '<Button aria-label="Mais ações para a linha" size="icon" />',
    "<Button\n  aria-label={\n    `Mais ações para row`\n  }\n/>",
    "<Button aria-label='Mais ações para x' />",
    'import MoreIcon from "lucide-react/dist/esm/icons/ellipsis";\n<DropdownMenuTrigger render={<Button aria-label={moreLabel(row)} />}><MoreIcon /></DropdownMenuTrigger>',
    "import Dots from 'lucide-react/dist/esm/icons/ellipsis';\nconst Menu = () => <DropdownMenuTrigger>…</DropdownMenuTrigger>;",
  ])("%s reprova num arquivo qualquer (controle plantado)", (text) => {
    expect(
      handRowMenuFaults(["src/sales/sale-list.tsx"], () => text)
    ).toHaveLength(1);
  });

  it("a exceção vale para o caminho exato: a peça passa e o mesmo nome em outra pasta reprova (controle plantado)", () => {
    const plant = "<Button aria-label={`Mais ações para name`} />";
    expect(handRowMenuFaults([ROW_MENU_COMPONENT], () => plant)).toEqual([]);
    expect(handRowMenuFaults(["src/x/row-menu.tsx"], () => plant)).toHaveLength(
      1
    );
    expect(
      handRowMenuFaults(["src/ui/row-menu.tsx.bak"], () => plant)
    ).toHaveLength(1);
  });

  it.each([
    "<RowMenu label={`Mais ações para item`}>…</RowMenu>",
    '<Button aria-label={label} size="icon" />',
    'const selector = `[data-product-id="p1"] [aria-label^="Mais ações para"]`;',
    "// <Button aria-label={`Mais ações para x`} />",
    "{/* <Button aria-label={`Mais ações para x`} /> */}",
    '<Button aria-label="Mais opções" />',
    'import EllipsisIcon from "lucide-react/dist/esm/icons/ellipsis";\n<EllipsisIcon aria-hidden="true" />',
    'import { DropdownMenuTrigger } from "@/ui/dropdown-menu";\n<DropdownMenuTrigger>Tema</DropdownMenuTrigger>',
  ])("%s passa (controle plantado)", (text) => {
    expect(handRowMenuFaults(["src/sales/sale-list.tsx"], () => text)).toEqual(
      []
    );
  });
});

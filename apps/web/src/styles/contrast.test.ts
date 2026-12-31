import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * The contrast map of the v5.1 tokens (docs/design/contraste-v5.1.md, ADR 0103): every pair of the two tables is
 * measured again from theme.css, OKLCH to sRGB, WCAG 2.x. A pair fails below its target or when it drifts from
 * the ratio the document states, so a token change cannot leave the map behind.
 */
const theme = readFileSync(
  new URL("../../../../packages/ui/src/theme.css", import.meta.url),
  "utf8"
);
const map = readFileSync(
  new URL("../../../../docs/design/contraste-v5.1.md", import.meta.url),
  "utf8"
);

const adminSheet = readFileSync(
  new URL("../../../admin/ui/admin.css", import.meta.url),
  "utf8"
);
const ADMIN_DARK_CURRENT_TAB =
  /@media \(prefers-color-scheme: dark\) \{\s*\.tabs a\[aria-current=page\] \{[^}]*border-color: var\(--input\);/;
type Rgb = [number, number, number];
const OKLCH =
  /--([a-z0-9-]+):\s*oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*(?:\/\s*([\d.]+))?\s*\)/g;

function block(selector: string) {
  const start = theme.indexOf(`${selector} {`);
  return theme.slice(start, theme.indexOf("\n}", start));
}

function tokens(css: string) {
  const values = new Map<string, { alpha: number; rgb: Rgb }>();
  for (const match of css.matchAll(OKLCH)) {
    const [, name, l, c, h, alpha] = match;
    values.set(name as string, {
      alpha: alpha === undefined ? 1 : Number(alpha),
      rgb: oklchToSrgb(Number(l), Number(c), Number(h)),
    });
  }
  return values;
}

/** OKLCH to gamma-encoded sRGB in [0, 1] (Björn Ottosson's OKLab matrices), clipped to the gamut. */
function oklchToSrgb(l: number, c: number, h: number): Rgb {
  const a = c * Math.cos((h * Math.PI) / 180);
  const b = c * Math.sin((h * Math.PI) / 180);
  const l_ = (l + 0.396_337_777_4 * a + 0.215_803_757_3 * b) ** 3;
  const m_ = (l - 0.105_561_345_8 * a - 0.063_854_172_8 * b) ** 3;
  const s_ = (l - 0.089_484_177_5 * a - 1.291_485_548 * b) ** 3;
  const linear = [
    4.076_741_662_1 * l_ - 3.307_711_591_3 * m_ + 0.230_969_929_2 * s_,
    -1.268_438_004_6 * l_ + 2.609_757_401_1 * m_ - 0.341_319_396_5 * s_,
    -0.004_196_086_3 * l_ - 0.703_418_614_7 * m_ + 1.707_614_701 * s_,
  ];
  return linear.map((value) => {
    const v = Math.min(1, Math.max(0, value));
    return v <= 0.003_130_8 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055;
  }) as Rgb;
}

function luminance([r, g, b]: Rgb) {
  const channel = (v: number) =>
    v <= 0.040_45 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

const over = (top: Rgb, alpha: number, bottom: Rgb): Rgb =>
  top.map((v, i) => alpha * v + (1 - alpha) * (bottom[i] as number)) as Rgb;

const CELL = /^`([a-z0-9-]+)(?:\/(\d+))?(?: sobre ([a-z0-9-]+))?`$/;

function color(cell: string, palette: ReturnType<typeof tokens>): Rgb {
  const [, name, percent, base] = CELL.exec(cell) ?? [];
  const top = palette.get(name as string);
  if (!top) {
    throw new Error(`unknown token in ${cell}`);
  }
  if (base === undefined) {
    return top.rgb;
  }
  const bottom = palette.get(base);
  if (!bottom) {
    throw new Error(`unknown token in ${cell}`);
  }
  // `x/NN sobre y` is the utility with an opacity; `x sobre y` is a token that carries its own alpha (the dark borders)
  const alpha = percent === undefined ? top.alpha : Number(percent) / 100;
  return over(top.rgb, alpha, bottom.rgb);
}

function ratio(a: Rgb, b: Rgb) {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [
    number,
    number,
  ];
  return (high + 0.05) / (low + 0.05);
}

function pairs(section: string) {
  const start = map.indexOf(`## ${section}`);
  const end = map.indexOf("\n## ", start + 1);
  return map
    .slice(start, end === -1 ? undefined : end)
    .split("\n")
    .filter((line) => line.startsWith("| `"))
    .map((line) => {
      const cells = line.split("|").map((cell) => cell.trim());
      return {
        background: cells[1]?.split(" / ")[1] as string,
        expected: Number(cells[4]?.replaceAll("*", "")),
        foreground: cells[1]?.split(" / ")[0] as string,
        target: Number(cells[5]),
        use: cells[2] as string,
      };
    });
}

describe.each([
  ["Tema claro", tokens(block(":root"))],
  [
    "Tema escuro",
    new Map([...tokens(block(":root")), ...tokens(block(".dark"))]),
  ],
])("contraste da v5.1, %s", (section, palette) => {
  const rows = pairs(section);

  it("reads the table of the document", () => {
    expect(rows.length).toBeGreaterThan(50);
  });

  it.each(rows)(
    "$foreground / $background ($use): at least $target, as documented ($expected)",
    (row) => {
      const measured = ratio(
        color(row.foreground, palette),
        color(row.background, palette)
      );
      expect(measured).toBeGreaterThanOrEqual(row.target);
      expect(Math.abs(measured - row.expected)).toBeLessThanOrEqual(0.1);
    }
  );
});

/**
 * The two colors of the charts of src/ui/charts/: the ink (`--chart-5`, the series) and the middle gray
 * (`--chart-3`, the dashed second series and the third part of a bar), each over the card they are drawn on. Both pairs
 * are rows of the tables above; this one says they cannot be taken out of the map, and holds them to the bar of a graphic
 * element (WCAG 1.4.11, 3:1) with the ink held to the 4.5:1 of text, since the line carries the series for whoever
 * cannot tell the gradient apart.
 */
describe.each([
  ["Tema claro", tokens(block(":root"))],
  [
    "Tema escuro",
    new Map([...tokens(block(":root")), ...tokens(block(".dark"))]),
  ],
])("contraste dos gráficos, %s", (section, palette) => {
  const rows = pairs(section);

  it.each([
    ["`chart-3`", 3],
    ["`chart-5`", 4.5],
    // the hatch of an unknown day (Resultado, AC-9): it always comes with words, and still reaches the bar of a graphic
    ["`chart-unknown`", 3],
  ] as const)(
    "%s / `card` is in the map and reaches %d:1",
    (foreground, bar) => {
      const row = rows.find(
        (item) => item.foreground === foreground && item.background === "`card`"
      );
      expect(row, `${foreground} / card is not in "${section}"`).toBeDefined();
      expect(
        ratio(color(foreground, palette), color("`card`", palette))
      ).toBeGreaterThanOrEqual(bar);
    }
  );
});

/**
 * The bar of "Por categoria" (Despesas): `--chart-2`, the color of the expenses in the bar of parts of the Resultado,
 * over the `--muted` track it grows on. The bar is a drawing beside the written name, share and amount, and still
 * reaches the 3:1 of a graphic element (WCAG 1.4.11) in both themes.
 */
describe.each([
  ["Tema claro", tokens(block(":root"))],
  [
    "Tema escuro",
    new Map([...tokens(block(":root")), ...tokens(block(".dark"))]),
  ],
])("contraste da barra de Por categoria, %s", (section, palette) => {
  it("`chart-2` / `muted` is in the map and reaches 3:1", () => {
    const row = pairs(section).find(
      (item) => item.foreground === "`chart-2`" && item.background === "`muted`"
    );
    expect(row, `chart-2 / muted is not in "${section}"`).toBeDefined();
    expect(
      ratio(color("`chart-2`", palette), color("`muted`", palette))
    ).toBeGreaterThanOrEqual(3);
  });
});

/**
 * The step of the hour of the "Primeiros passos" (Início): its icon is `primary` (ink) over the tint of the circle
 * (`primary/10`) and its border is `primary` over the card, never the brand red (which reads as an error in a box).
 * Both pairs are rows of the tables above; this one says they cannot leave the map, and holds the icon to the 4.5:1 of
 * text and the border to the 3:1 of a graphic element.
 */
describe.each([
  ["Tema claro", tokens(block(":root"))],
  [
    "Tema escuro",
    new Map([...tokens(block(":root")), ...tokens(block(".dark"))]),
  ],
])("contraste do passo atual, %s", (section, palette) => {
  const rows = pairs(section);

  it.each([
    ["`primary`", "`primary/10 sobre card`", 4.5],
    ["`primary`", "`card`", 3],
  ] as const)(
    "%s / %s is in the map and reaches %d:1",
    (foreground, background, bar) => {
      const row = rows.find(
        (item) =>
          item.foreground === foreground && item.background === background
      );
      expect(
        row,
        `${foreground} / ${background} is not in "${section}"`
      ).toBeDefined();
      expect(
        ratio(color(foreground, palette), color(background, palette))
      ).toBeGreaterThanOrEqual(bar);
    }
  );
});

/**
 * The ring and the box of the "Primeiros passos" (menu and Início): the arc of the ring is ink over the sidebar and over
 * the card, the check is ink over `primary/10`, and the words of a done step are `muted-foreground` over the soft row
 * (`muted/50`). The drawings are graphic elements (3:1, WCAG 1.4.11) and the words are text (4.5:1). Each pair is a row of
 * the tables above; this one says they cannot leave the map.
 */
describe.each([
  ["Tema claro", tokens(block(":root"))],
  [
    "Tema escuro",
    new Map([...tokens(block(":root")), ...tokens(block(".dark"))]),
  ],
])("contraste do anel e do passo feito, %s", (section, palette) => {
  const rows = pairs(section);

  it.each([
    ["`primary`", "`sidebar`", 3],
    ["`primary`", "`card`", 3],
    ["`primary`", "`primary/10 sobre card`", 3],
    ["`muted-foreground`", "`muted/50 sobre card`", 4.5],
  ] as const)(
    "%s / %s reaches %d:1 and is in the map",
    (foreground, background, bar) => {
      const row = rows.find(
        (item) =>
          item.foreground === foreground && item.background === background
      );
      expect(
        row,
        `${foreground} / ${background} is not in "${section}"`
      ).toBeDefined();
      expect(
        ratio(color(foreground, palette), color(background, palette))
      ).toBeGreaterThanOrEqual(bar);
    }
  );
});

/**
 * The timeline of the sale detail (src/sales/sale-timeline.tsx), over the card: the word in `card-foreground` and the
 * time in `muted-foreground` are text (4.5:1), and the three dots (the sale's `chart-sales`, `destructive`, and the
 * supporting `muted-foreground`) are graphic elements that carry no meaning alone (WCAG 1.4.11, 3:1). Each pair is a row
 * of the tables above, so a token change that breaks one is read there too.
 */
describe.each([
  ["Tema claro", tokens(block(":root"))],
  [
    "Tema escuro",
    new Map([...tokens(block(":root")), ...tokens(block(".dark"))]),
  ],
])("contraste da linha do tempo da venda, %s", (section, palette) => {
  const rows = pairs(section);

  it.each([
    ["`card-foreground`", "texto do evento", 4.5],
    ["`muted-foreground`", "hora do evento", 4.5],
    ["`muted-foreground`", "ponto neutro", 3],
    ["`chart-sales`", "ponto da venda", 3],
    ["`destructive`", "ponto da venda cancelada", 3],
  ] as const)(
    "%s / `card` (%s) reaches %d:1 and is in the map",
    (foreground, _use, bar) => {
      const row = rows.find(
        (item) => item.foreground === foreground && item.background === "`card`"
      );
      expect(row, `${foreground} / card is not in "${section}"`).toBeDefined();
      expect(
        ratio(color(foreground, palette), color("`card`", palette))
      ).toBeGreaterThanOrEqual(bar);
    }
  );
});

/**
 * The `--input` border of a field on the `--muted` strip (the lowered block inside a card), which sits lighter than the
 * card in the dark. It is a graphic element (WCAG 1.4.11, 3:1); with `--input` at L 0.55 it measured 2.81.
 */
describe("contraste do contorno do campo sobre muted, tema escuro", () => {
  const palette = new Map([
    ...tokens(block(":root")),
    ...tokens(block(".dark")),
  ]);
  const rows = pairs("Tema escuro");

  it("`input` / `muted` reaches 3:1 and is in the map", () => {
    const row = rows.find(
      (item) => item.foreground === "`input`" && item.background === "`muted`"
    );
    expect(row, "input / `muted` is not in the map").toBeDefined();
    expect(
      ratio(color("`input`", palette), color("`muted`", palette))
    ).toBeGreaterThanOrEqual(3);
  });
});

/**
 * The framed card (Início blocks, from 760 px): the title and the foot sit on `--frame`, and the panel in `--card` stands
 * out of it. `--card` against `--frame` does not reach the 3:1 of a graphic edge in either theme, so the panel must carry
 * the 1 px `--border` line (AC-2.4); the test reads the class of the panel and fails if the line goes while the pair is
 * under 3:1, and holds the text on the frame to the 4.5:1 of text.
 */
const cardSource = readFileSync(
  new URL("../ui/card.tsx", import.meta.url),
  "utf8"
);
const PANEL_CLASS = /function CardFramePanel[\s\S]*?cn\(\s*"([^"]*)"/;

describe.each([
  ["Tema claro", tokens(block(":root"))],
  [
    "Tema escuro",
    new Map([...tokens(block(":root")), ...tokens(block(".dark"))]),
  ],
])("contraste da moldura do cartão, %s", (_section, palette) => {
  it("o painel tem o fio de --border enquanto --card sobre --frame fica abaixo de 3:1", () => {
    const edge = ratio(color("`card`", palette), color("`frame`", palette));
    const panel = PANEL_CLASS.exec(cardSource)?.[1] ?? "";
    expect(panel).not.toBe("");
    if (edge < 3) {
      expect(panel.split(" ")).toContain("md:ring-1");
      expect(panel.split(" ")).toContain("md:ring-border");
    }
  });

  it("o título e o pé (foreground) e a ação de cabeçalho (muted-foreground) leem sobre --frame com 4,5:1", () => {
    for (const text of ["`foreground`", "`muted-foreground`"]) {
      expect(
        ratio(color(text, palette), color("`frame`", palette))
      ).toBeGreaterThanOrEqual(4.5);
    }
  });
});

/**
 * The tab of a screen in the `line` variant (src/ui/tabs.tsx) over the page: the 2 px stroke under the open tab is ink
 * (a graphic element, 3:1, WCAG 1.4.11) and the words of a closed tab are `muted-foreground` (text, 4.5:1). Both pairs
 * are rows of the tables above, so the stroke and the closed tab cannot leave the map; the stroke is never the brand
 * color.
 */
describe.each([
  ["Tema claro", tokens(block(":root"))],
  [
    "Tema escuro",
    new Map([...tokens(block(":root")), ...tokens(block(".dark"))]),
  ],
])("contraste da aba de tela em linha, %s", (section, palette) => {
  const rows = pairs(section);

  it.each([
    ["`foreground`", "traço de 2 px sob a aba de tela aberta", 3],
    ["`muted-foreground`", "texto da aba de tela fechada", 4.5],
  ] as const)(
    "%s (%s) reaches %d:1 and is in the map",
    (foreground, use, bar) => {
      const row = rows.find(
        (item) =>
          item.foreground === foreground &&
          item.background === "`background`" &&
          item.use.startsWith(use)
      );
      expect(row, `${use} is not in "${section}"`).toBeDefined();
      expect(
        ratio(color(foreground, palette), color("`background`", palette))
      ).toBeGreaterThanOrEqual(bar);
    }
  );
});

const badgeSource = readFileSync(
  new URL("../ui/badge.tsx", import.meta.url),
  "utf8"
);
const BADGE_VARIANTS = /variant:\s*\{([\s\S]*?)\n\s*\}/;
const WHITESPACE = /\s+/;
const DARK_PREFIX = /^dark:/;
const TEXT_SIZE_CLASS =
  /^text-(?:xs|sm|base|lg|[2-9]?xl|\[[\d.]+(?:px|rem|em|%)\])(?:\/[\w.[\]]+)?$/;
const NOT_A_COLOR_CLASS =
  /^(?:text-(?:left|center|right|justify|start|end|wrap|nowrap|balance|pretty|ellipsis|clip|shadow-[\w-]+)|bg-(?:no-repeat|repeat(?:-x|-y|-round|-space)?|clip-(?:border|padding|content|text)|origin-(?:border|padding|content)|fixed|local|scroll|auto|cover|contain|none|(?:top|bottom|left|right|center)(?:-(?:top|bottom|left|right))?|(?:size|position)-[\w./[\]-]+|blend-[\w-]+))$/;
const BADGE_COLOR_CLASS = /^[a-z]+-([a-z-]+?)(?:\/(\d+))?$/;
const BADGE_VARIANT_ENTRY = /(\w+):\s*"([^"]*)"/g;
const BADGE_VARIANT_KEY = /^\s*[\w"'`]+:/gm;

const badgeBlock = BADGE_VARIANTS.exec(badgeSource)?.[1] ?? "";
const badgeVariants = [...badgeBlock.matchAll(BADGE_VARIANT_ENTRY)].map(
  ([, name, classes]) => ({
    classes: classes as string,
    name: name as string,
  })
);

function badgePair(
  classes: string,
  palette: ReturnType<typeof tokens>,
  dark: boolean
) {
  const items = classes.split(WHITESPACE).filter(Boolean);
  const light = items.filter((item) => !item.includes(":"));
  const darkOnly = dark
    ? items.filter((item) => DARK_PREFIX.test(item) && !item.includes(":", 5))
    : [];
  const pick = (utility: string) => {
    const read = (list: string[]) =>
      list
        .map((item) => item.replace(DARK_PREFIX, ""))
        .filter(
          (item) =>
            item.startsWith(`${utility}-`) &&
            !TEXT_SIZE_CLASS.test(item) &&
            !NOT_A_COLOR_CLASS.test(item)
        )
        .map((item) => {
          const match = BADGE_COLOR_CLASS.exec(item);
          if (!(match && palette.has(match[1] as string))) {
            throw new Error(
              `class "${item}" is not a ${utility}-<token> of theme.css`
            );
          }
          return match;
        })
        .at(-1);
    return read(darkOnly) ?? read(light);
  };
  const fill = pick("bg");
  const text = pick("text");
  if (!(fill && text)) {
    return null;
  }
  if (text[2]) {
    throw new Error(
      `text-${text[1]}/${text[2]} has an opacity on the text: use a plain text-<token> so the pair is measured`
    );
  }
  const background = fill[2] ? `${fill[1]}/${fill[2]} sobre sidebar` : fill[1];
  return {
    background: `\`${background}\``,
    foreground: `\`${text[1]}\``,
  };
}

describe("variantes do Badge lidas de ui/badge.tsx", () => {
  it("lê toda variante do arquivo, sem cortar nem pular nenhuma", () => {
    expect(badgeVariants.map((item) => item.name)).toEqual(
      expect.arrayContaining([
        "destructive",
        "ink",
        "outline",
        "secondary",
        "warning",
      ])
    );
    expect(
      badgeVariants.length,
      'a variant of src/ui/badge.tsx was not read: write each as `name: "classes"` on one line of the `variant` object'
    ).toBe(badgeBlock.match(BADGE_VARIANT_KEY)?.length);
  });
});

/**
 * The `Badge` (src/ui/badge.tsx): the pair of each variant is read from the classes of the variant in the source, so
 * a color changed there is measured and a variant added there is measured too. The text is the `text-*` token and the
 * fill the `bg-*` token (`dark:bg-*` replaces it in the dark theme); a fill with an opacity is a tint over the header
 * (`sidebar`, where the sync chip sits), a plain one is solid. All are text (4.5:1, WCAG 1.4.3) and each pair must be
 * a row of the tables above, so a token change that breaks one is read there too.
 */
describe.each([
  ["Tema claro", tokens(block(":root")), false],
  [
    "Tema escuro",
    new Map([...tokens(block(":root")), ...tokens(block(".dark"))]),
    true,
  ],
] as const)("contraste do Badge, %s", (section, palette, dark) => {
  const rows = pairs(section);

  it.each(badgeVariants)(
    "variante $name reaches 4.5:1 and is in the map",
    ({ classes, name }) => {
      const pair = badgePair(classes, palette, dark);
      expect(
        pair,
        `Badge variant "${name}" in src/ui/badge.tsx has no readable pair: give it a bg-<token> and a text-<token> class of theme.css`
      ).not.toBeNull();
      const { background, foreground } = pair as NonNullable<typeof pair>;
      const row = rows.find(
        (item) =>
          item.foreground === foreground && item.background === background
      );
      expect(
        row,
        `Badge variant "${name}": ${foreground} / ${background} is not in "${section}" of docs/design/contraste-v5.1.md; add the row with its measured ratio, or use a pair already in the map`
      ).toBeDefined();
      expect(
        ratio(color(foreground, palette), color(background, palette))
      ).toBeGreaterThanOrEqual(4.5);
    }
  );
});

const NOT_A_COLOR_CASES = [
  "text-left",
  "text-center",
  "text-right",
  "text-justify",
  "text-start",
  "text-end",
  "text-wrap",
  "text-nowrap",
  "text-balance",
  "text-pretty",
  "text-ellipsis",
  "text-clip",
  "text-shadow-2xs",
  "text-shadow-lg",
  "text-shadow-none",
  "text-shadow-red-500",
  "text-shadow-sky-500",
  "bg-no-repeat",
  "bg-repeat",
  "bg-repeat-x",
  "bg-repeat-y",
  "bg-repeat-round",
  "bg-repeat-space",
  "bg-clip-border",
  "bg-clip-padding",
  "bg-clip-content",
  "bg-clip-text",
  "bg-origin-border",
  "bg-origin-padding",
  "bg-origin-content",
  "bg-fixed",
  "bg-local",
  "bg-scroll",
  "bg-auto",
  "bg-cover",
  "bg-contain",
  "bg-none",
  "bg-top",
  "bg-bottom",
  "bg-left",
  "bg-right",
  "bg-center",
  "bg-top-left",
  "bg-top-right",
  "bg-bottom-left",
  "bg-bottom-right",
  "bg-left-top",
  "bg-left-bottom",
  "bg-right-top",
  "bg-right-bottom",
  "bg-size-cover",
  "bg-size-[auto_10px]",
  "bg-size-[1.5rem_2rem]",
  "bg-size-[100px/50px]",
  "bg-position-[top_left]",
  "bg-position-[0.5rem_1.25rem]",
  "bg-position-[10px/20px]",
  "bg-position-[-1rem_-2rem]",
  "bg-position-center",
  "bg-blend-multiply",
  "bg-blend-color-dodge",
] as const;

const menuProgressSource = readFileSync(
  new URL("../app-shell/menu-progress.tsx", import.meta.url),
  "utf8"
);
const DEFAULT_BADGE_VARIANT = /defaultVariants:\s*\{\s*variant:\s*"(\w+)"/;
const MENU_BADGE = /<Badge([^>]*)>\s*Assinatura\s*<\/Badge>/;

/**
 * The "Assinatura" mark of the trial line at the foot of the menu is the `Badge` with no variant and no color class of
 * its own, so its pair is the one of the default variant of `ui/badge.tsx`: read from there, it is in the map of the
 * two themes and reaches 4.5:1 (WCAG 1.4.3). A variant or a `text-*`/`bg-*` class added to the mark leaves this pair.
 */
describe.each([
  ["Tema claro", tokens(block(":root")), false],
  [
    "Tema escuro",
    new Map([...tokens(block(":root")), ...tokens(block(".dark"))]),
    true,
  ],
] as const)(
  "contraste do selo Assinatura do menu, %s",
  (section, palette, dark) => {
    it("usa a variante padrão do Badge, sem cor própria, e o par chega a 4.5:1", () => {
      const attributes = MENU_BADGE.exec(menuProgressSource)?.[1];
      expect(
        attributes,
        'the "Assinatura" mark of src/app-shell/menu-progress.tsx must be a `<Badge>`'
      ).toBeDefined();
      expect((attributes as string).trim()).toBe("");
      const name = DEFAULT_BADGE_VARIANT.exec(badgeSource)?.[1];
      const variant = badgeVariants.find((item) => item.name === name);
      expect(
        variant,
        "the default variant of the Badge was not read"
      ).toBeDefined();
      const pair = badgePair(
        (variant as NonNullable<typeof variant>).classes,
        palette,
        dark
      );
      const { background, foreground } = pair as NonNullable<typeof pair>;
      expect(
        pairs(section).find(
          (item) =>
            item.foreground === foreground && item.background === background
        ),
        `${foreground} / ${background} is not in "${section}" of docs/design/contraste-v5.1.md`
      ).toBeDefined();
      expect(
        ratio(color(foreground, palette), color(background, palette))
      ).toBeGreaterThanOrEqual(4.5);
    });
  }
);

describe("badgePair: a ordem das classes e as utilidades que não são cor", () => {
  const palette = new Map([
    ...tokens(block(":root")),
    ...tokens(block(".dark")),
  ]);

  it("mede o mesmo par com a classe dark: antes ou depois da clara", () => {
    const normal = "bg-card text-foreground dark:bg-secondary";
    const inverted = "dark:bg-secondary bg-card text-foreground";
    expect(badgePair(inverted, palette, true)).toEqual(
      badgePair(normal, palette, true)
    );
    expect(badgePair(inverted, palette, true)?.background).toBe("`secondary`");
    expect(badgePair(inverted, palette, false)).toEqual(
      badgePair(normal, palette, false)
    );
    expect(badgePair(inverted, palette, false)?.background).toBe("`card`");
  });

  it("mede cada ramo de tamanho, também com o prefixo dark:", () => {
    const base = badgePair("bg-card text-foreground", palette, true);
    for (const size of [
      "text-xs",
      "text-sm",
      "text-base",
      "text-lg",
      "text-xl",
      "text-2xl",
      "text-9xl",
      "text-[11px]",
      "text-[0.75rem]",
      "text-[0.75em]",
      "text-[110%]",
      "text-sm/6",
      "text-base/[1.5]",
    ]) {
      for (const dark of [false, true]) {
        const expected = badgePair("bg-card text-foreground", palette, dark);
        expect(
          badgePair(`bg-card text-foreground ${size}`, palette, dark),
          `${size} depois das cores`
        ).toEqual(expected);
        expect(
          badgePair(`${size} bg-card text-foreground`, palette, dark),
          `${size} antes das cores`
        ).toEqual(expected);
      }
      expect(
        badgePair(`bg-card text-foreground dark:${size}`, palette, true),
        `dark:${size}`
      ).toEqual(base);
    }
  });

  it.each(NOT_A_COLOR_CASES)(
    "ignora %s, que não é cor, sem erro de token",
    (other) => {
      for (const dark of [false, true]) {
        const expected = badgePair("bg-card text-foreground", palette, dark);
        expect(
          badgePair(`${other} bg-card text-foreground`, palette, dark),
          `${other} antes das cores`
        ).toEqual(expected);
        expect(
          badgePair(`bg-card text-foreground ${other}`, palette, dark),
          `${other} depois das cores`
        ).toEqual(expected);
        expect(
          badgePair(`bg-card text-foreground dark:${other}`, palette, dark),
          `dark:${other}`
        ).toEqual(expected);
      }
    }
  );

  it.each([
    "text-leftover",
    "text-end-foo",
    "text-shadow",
    "bg-cover-x",
    "bg-top-leftish",
    "bg-nonexistent",
  ])(
    "%s quase casa com uma utilidade que não é cor e segue recusada",
    (near) => {
      expect(() =>
        badgePair(`bg-card text-foreground ${near}`, palette, false)
      ).toThrow(`class "${near}" is not a`);
    }
  );

  it("a utilidade que não é cor não esconde a cor que vem depois", () => {
    expect(
      badgePair("bg-card text-center text-foreground", palette, false)
    ).toEqual(badgePair("bg-card text-foreground", palette, false));
    expect(
      badgePair(
        "bg-card bg-no-repeat bg-secondary text-foreground",
        palette,
        false
      )?.background
    ).toBe("`secondary`");
  });

  it.each(badgeVariants)(
    "a variante real $name mede o mesmo par com utilidades que não são cor",
    ({ classes }) => {
      for (const dark of [false, true]) {
        expect(
          badgePair(
            `${classes} text-center bg-no-repeat text-sm`,
            palette,
            dark
          )
        ).toEqual(badgePair(classes, palette, dark));
      }
    }
  );

  it("só a classe dark: de um nível troca a clara", () => {
    for (const nested of [
      "dark:hover:bg-secondary",
      "hover:dark:bg-secondary",
    ]) {
      expect(
        badgePair(`bg-card text-foreground ${nested}`, palette, true)
          ?.background
      ).toBe("`card`");
    }
  });

  it("segue recusando text-* de cor arbitrária, que não é tamanho", () => {
    for (const arbitrary of ["text-[#fff]", "text-[var(--x)]"]) {
      expect(() =>
        badgePair(`bg-card text-foreground ${arbitrary}`, palette, false)
      ).toThrow("is not a text-<token> of theme.css");
    }
  });

  it("segue recusando text-* que não é token nem tamanho", () => {
    expect(() => badgePair("bg-card text-nao-existe", palette, false)).toThrow(
      "is not a text-<token> of theme.css"
    );
  });
});

/**
 * The ring of `InsetBlock tone="destructive"` (the confirmation of what cannot be undone, in the row itself): the
 * opacity is read from the component, not copied here, and `destructive` at that opacity over the `--muted` the block
 * is filled with has to keep the 3:1 of a graphic element (WCAG 1.4.11) in both themes.
 */
const insetSource = readFileSync(
  new URL("../ui/inset-block.tsx", import.meta.url),
  "utf8"
);
const DESTRUCTIVE_RING = /ring-destructive\/(\d+)/g;

describe.each([
  ["Tema claro", tokens(block(":root"))],
  [
    "Tema escuro",
    new Map([...tokens(block(":root")), ...tokens(block(".dark"))]),
  ],
])("contraste do anel da confirmação destrutiva, %s", (section, palette) => {
  it("o anel destructive sobre --muted está no mapa e fica em pelo menos 3:1", () => {
    const rings = [...insetSource.matchAll(DESTRUCTIVE_RING)].map(
      (match) => match[1] as string
    );
    expect(rings).toHaveLength(1);
    const foreground = `\`destructive/${rings[0]} sobre muted\``;
    const row = pairs(section).find(
      (item) => item.foreground === foreground && item.background === "`muted`"
    );
    expect(
      row,
      `${foreground} / muted is not in "${section}" of docs/design/contraste-v5.1.md; add the row with its measured ratio`
    ).toBeDefined();
    expect(
      ratio(color(foreground, palette), color("`muted`", palette))
    ).toBeGreaterThanOrEqual(3);
  });
});

/**
 * The open option of the segmented strip (Tabs `segmented`, and the Admin's `.tabs`) in the dark: its fill, `--secondary`,
 * is the color of the `--muted` strip, so the 1 px `--input` outline is what says which one is open (WCAG 1.4.11, 3:1).
 */
describe("contraste da opção escolhida da faixa segmentada, tema escuro", () => {
  const palette = new Map([
    ...tokens(block(":root")),
    ...tokens(block(".dark")),
  ]);
  const rows = pairs("Tema escuro");

  it("`input` / `muted` is in the map as the outline of the open option and reaches 3:1", () => {
    const row = rows.find(
      (item) =>
        item.foreground === "`input`" &&
        item.background === "`muted`" &&
        item.use.startsWith("contorno de 1 px da opção escolhida")
    );
    expect(
      row,
      "the outline of the segmented strip is not in the map"
    ).toBeDefined();
    expect(
      ratio(color("`input`", palette), color("`muted`", palette))
    ).toBeGreaterThanOrEqual(3);
  });

  it("the Admin's sheet outlines the current tab of `.tabs` in the dark", () => {
    expect(adminSheet).toMatch(ADMIN_DARK_CURRENT_TAB);
  });
});

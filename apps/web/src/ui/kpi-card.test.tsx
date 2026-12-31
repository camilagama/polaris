import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { formatBrlAmount } from "@/lib/format";
import {
  DeltaChip,
  HeroPercent,
  HeroValue,
  type KpiDelta,
  KPI_STRIP,
  KpiTile,
  KpiTileSkeleton,
} from "./kpi-card";
import { splitAmountWidthEm } from "./money";

/** What a reader gets from the markup: its text, with no tags. */
const textOf = (markup: string) =>
  markup
    .split("<")
    .map((piece) => piece.slice(piece.indexOf(">") + 1))
    .join("");

/**
 * The geometry of a KPI tile does not depend on what it says now: the support line is always there, and the number, the dash and "R$ ••••" share
 * one box of exactly the line height. The heights themselves are measured in the browser (e2e-real/cls).
 */

const CLASS_ATTRIBUTE = /class="([^"]*)"/;
const CURRENCY_SPAN = /<span class="([^"]*)" data-money-currency/;
const FIT_IN_CQW_XL = /min\(var\(--text-value-xl\), ([\d.]+)cqw\)/;
const FIT_IN_CQW = /min\(var\(--text-value-lg\), ([\d.]+)cqw\)/;
const CHIP_NUMBER_MONO = /class="font-mono" data-kpi-delta-text/;
const TEXT_IN_REM = /text-\[[\d.]+rem\]/;

const TILE_CHIP_THEN_NOTE =
  /data-kpi-note-row=""><span class="shrink-0[^"]*" data-kpi-chip-row=""><span data-kpi-delta="down">[^<]*<\/span><\/span>2 vendas/;

const PILL_THEN_AGAINST =
  /data-kpi-pill=""[^>]*>.*\+30,0%<\/span>.*<\/span><span[^>]*data-kpi-delta-against=""[^>]*>vs\. 07\/10 a 05\/11<\/span>/;

const DOT_AFTER_CHIP = /after:content-\[(?:'|&#x27;)·(?:'|&#x27;)\]/;

const DOT_FOR_DETAIL =
  /group-has-\[\[data-kpi-flat-sentence\]\]\/support:before:content-\[(?:'|&#x27;)·(?:'|&#x27;)\]/;

const tile = (props: Partial<Parameters<typeof KpiTile>[0]>) =>
  renderToStaticMarkup(
    <KpiTile
      entity="sales"
      id="kpi"
      title="Vendas"
      value={<HeroValue amount="129.90" />}
      {...props}
    />
  );

describe("KpiTile", () => {
  it("is a region named by its title, with no chip and no note when it has none", () => {
    const bare = tile({});
    expect(bare).toContain('role="region"');
    expect(bare).toContain('aria-labelledby="kpi"');
    expect(bare).not.toContain("data-kpi-delta");
    expect(bare).not.toContain("data-kpi-chip-row");
    expect(tile({ note: "2 vendas" })).toContain("2 vendas");
  });

  it("puts the chip and the note on the one support line, under the number", () => {
    const markup = tile({
      chip: <span data-kpi-delta="down">↓ -100,0%</span>,
      note: "2 vendas",
    });
    expect(markup).toMatch(TILE_CHIP_THEN_NOTE);
    expect(markup.indexOf("data-kpi-value")).toBeLessThan(
      markup.indexOf("data-kpi-note-row")
    );
  });

  it("draws a dot after the sentence of a flat change, only when a count follows it, and never in the text", () => {
    const flat = <span data-kpi-delta="flat">igual a setembro</span>;
    const withNote = tile({ chip: flat, note: "3 vendas" });
    expect(withNote).toMatch(DOT_AFTER_CHIP);
    expect(textOf(withNote)).toContain("igual a setembro3 vendas");
    expect(tile({ chip: flat })).not.toMatch(DOT_AFTER_CHIP);
  });

  it("draws the dot between a flat sentence and a count that is the detail of the row, inside the box that shows the count whole or not at all", () => {
    const flat = <span data-kpi-delta="flat">igual a setembro</span>;
    const covered = tile({
      chip: flat,
      oneLine: true,
      warningDetail: "3 vendas",
    });
    expect(covered).toMatch(DOT_FOR_DETAIL);
    expect(covered.indexOf("data-kpi-chip-row")).toBeLessThan(
      covered.indexOf("data-kpi-warning-detail")
    );
    expect(textOf(covered)).toContain("igual a setembro3 vendas");
    expect(textOf(covered)).not.toContain("·");
  });

  it("leaves the dot out of the markup of a count read with no chip, a day read or the sign of an estimate that is not whole", () => {
    const flat = <span data-kpi-delta="flat">igual a setembro</span>;
    const detail = { oneLine: true, warningDetail: "3 vendas" };
    expect(tile({ date: "Até 17/10", ...detail })).not.toMatch(DOT_FOR_DETAIL);
    expect(tile({ chip: flat, warning: "Incompleta", ...detail })).not.toMatch(
      DOT_FOR_DETAIL
    );
    expect(tile(detail)).not.toMatch(DOT_FOR_DETAIL);
  });
  it("puts the sparkline beside the number, and the date of a day read in the place of the chip", () => {
    const markup = tile({
      date: "Até 17/10",
      spark: <i data-spark="" />,
    });
    expect(markup).toContain('data-kpi-date="">Até 17/10');
    expect(markup).toContain('data-kpi-spark=""');
    expect(markup.indexOf("data-kpi-headline")).toBeLessThan(
      markup.indexOf("data-kpi-spark")
    );
    expect(tile({})).not.toContain("data-kpi-date");
    expect(tile({})).not.toContain("data-kpi-spark");
  });

  it("is 92 px tall at 3 lines, with no height kept for a foot or an action; a warning is the support line, never a fourth", () => {
    const markup = tile({ note: "2 vendas" });
    expect(markup).not.toContain("data-kpi-foot");
    expect(markup).not.toContain("data-kpi-warning");
    expect(markup).toContain("py-3");
    const warned = tile({
      chip: <i data-chip="" />,
      warning: "Incompleta",
      warningDetail: "5 de 23 dias sem custo",
    });
    expect(warned).toContain('data-kpi-warning=""');
    expect(warned.match(/data-kpi-note-row/g)).toHaveLength(1);
    expect(warned).toContain("h-5 flex-nowrap overflow-hidden");
    expect(warned.indexOf("Incompleta")).toBeLessThan(
      warned.indexOf("data-chip")
    );
    expect(warned.indexOf("data-chip")).toBeLessThan(
      warned.indexOf("5 de 23 dias sem custo")
    );
  });

  it("keeps the support line one line with a cover and a count that is shown whole or not at all", () => {
    const covered = tile({
      cover: <button data-cover="" type="button" />,
      note: null,
      oneLine: true,
      warningDetail: "2 vendas",
    });
    expect(covered.match(/data-kpi-note-row/g)).toHaveLength(1);
    expect(covered).toContain("h-5 flex-nowrap overflow-hidden");
    expect(covered).toContain("data-kpi-warning-detail");
    expect(covered).not.toContain("data-kpi-warning=");
    expect(covered.indexOf("data-cover")).toBeLessThan(
      covered.indexOf("data-kpi-note-row")
    );
  });
});

describe("HeroValue of a tile", () => {
  const sized = (amount: string) =>
    renderToStaticMarkup(<HeroValue amount={amount} tile />);
  const fit = (markup: string) => Number(FIT_IN_CQW.exec(markup)?.[1]);

  it("sizes the figure by the width of its own area: the longer the amount, the smaller the fit, and a short one keeps the token", () => {
    const short = fit(sized("0"));
    const long = fit(sized("-99640.35"));
    expect(long).toBeLessThan(short);
    expect(short).toBeGreaterThan(30);
    expect(long).toBeLessThan(30);
  });

  it("does not size a figure that is not a tile's, nor a dash", () => {
    expect(renderToStaticMarkup(<HeroValue amount="129.90" />)).not.toContain(
      "cqw"
    );
    expect(sized("129.90")).toContain("max(0.875rem");
    expect(
      renderToStaticMarkup(<HeroValue amount={null} tile />)
    ).not.toContain("cqw");
  });
});

describe("the display of a tile in Geist Mono", () => {
  const AREA_PX = 150;
  const FLOOR_PX = 17.5;
  const LARGE_PX = 32.5;
  const sizeAt = (amount: string) => {
    const fit = Number(
      FIT_IN_CQW.exec(
        renderToStaticMarkup(<HeroValue amount={amount} tile />)
      )?.[1]
    );
    return Math.max(FLOOR_PX, Math.min(LARGE_PX, (fit / 100) * AREA_PX));
  };
  const widthAt = (amount: string) =>
    splitAmountWidthEm(formatBrlAmount(amount)) * sizeAt(amount);

  it("fits the longest amounts in an area of 150 px with the letter at 20 px, above the floor of 14 px", () => {
    for (const amount of ["1234567.89", "-99640.35"]) {
      expect(widthAt(amount)).toBeLessThanOrEqual(AREA_PX);
      expect(sizeAt(amount)).toBeLessThan(LARGE_PX);
    }
  });

  it("keeps the token of the scale for a short amount", () => {
    expect(sizeAt("129.90")).toBe(LARGE_PX);
  });

  it("is in the mono face with no tracking in the amount, the dash and the percent", () => {
    for (const markup of [
      renderToStaticMarkup(<HeroValue amount="129.90" />),
      renderToStaticMarkup(<HeroValue amount={null} />),
      renderToStaticMarkup(<HeroPercent text="41,2%" />),
    ]) {
      expect(markup).toContain("font-mono");
      expect(markup).not.toContain("tracking-[");
    }
  });

  it("writes the words of an empty figure in Geist, not in the mono face", () => {
    const markup = renderToStaticMarkup(
      <HeroValue amount={null} emptyText="sem custo neste dia" />
    );
    expect(markup).toContain("font-sans");
  });

  it("sets the number of a percent chip in the mono face and an amount chip in Geist", () => {
    const base = { spoken: "subiu", trend: "up" } as const;
    const percent = renderToStaticMarkup(
      <DeltaChip delta={{ ...base, money: false, text: "+12%" }} />
    );
    const reais = renderToStaticMarkup(
      <DeltaChip delta={{ ...base, money: true, text: "+R$ 12,00" }} />
    );
    expect(percent).toMatch(CHIP_NUMBER_MONO);
    expect(reais).not.toMatch(CHIP_NUMBER_MONO);
  });
});

describe("HeroValue", () => {
  it("the number and the dash share the box of one line height", () => {
    for (const markup of [
      renderToStaticMarkup(<HeroValue amount="129.90" />),
      renderToStaticMarkup(<HeroValue amount={null} />),
    ]) {
      expect(markup).toContain("h-(--text-value-lg--line-height)");
      expect(markup).toContain("text-value-lg");
    }
  });

  it("says its empty text in the same box in place of the dash, and only when there is no amount", () => {
    const empty = renderToStaticMarkup(
      <HeroValue amount={null} emptyText="sem custo neste dia" />
    );
    expect(empty).toContain("h-(--text-value-lg--line-height)");
    expect(empty).toContain("sem custo neste dia");
    expect(empty).not.toContain("sem valor");
    expect(empty).not.toContain("—");
    const known = renderToStaticMarkup(
      <HeroValue amount="90.00" emptyText="sem custo neste dia" />
    );
    expect(known).toContain("90");
    expect(known).not.toContain("sem custo neste dia");
  });
});

describe("HeroValue sizes", () => {
  const AMOUNTS = ["129.90", "-99640.35", "12345.67", null] as const;
  const classesOf = (markup: string) => CLASS_ATTRIBUTE.exec(markup)?.[1] ?? "";
  const sizeClassesOf = (markup: string) =>
    classesOf(markup)
      .split(" ")
      .filter((name) => name.includes("value-") || name.startsWith("h-("));

  it("writes every amount of every card at one size, lg, with the weight 600 and no size in rem", () => {
    for (const amount of AMOUNTS) {
      const markup = renderToStaticMarkup(<HeroValue amount={amount} />);
      expect(markup).toContain("text-value-lg");
      expect(markup).not.toContain("text-value-xl");
      expect(markup).toContain("font-semibold");
      expect(markup).not.toContain("font-[650]");
      expect(markup).not.toMatch(TEXT_IN_REM);
    }
  });

  it("gives the same size and line classes to a short, a long, a negative and a missing amount", () => {
    const [first, ...rest] = AMOUNTS.map((amount) =>
      sizeClassesOf(renderToStaticMarkup(<HeroValue amount={amount} />))
    );
    expect(first).toContain("text-value-lg");
    for (const classes of rest) {
      expect(classes).toEqual(first);
    }
  });

  it("writes the R$ of every card the same: a size under the number, by the same classes, whatever the amount", () => {
    const currency = (amount: string) =>
      CURRENCY_SPAN.exec(
        renderToStaticMarkup(<HeroValue amount={amount} />)
      )?.[1];
    expect(currency("129.90")).toContain("text-[0.56em]");
    expect(currency("-99640.35")).toBe(currency("129.90"));
    expect(currency("12345.67")).toBe(currency("129.90"));
  });

  it("has no size above lg and no step: nothing in a card is made to be the principal", () => {
    const markup = renderToStaticMarkup(<HeroValue amount="-99640.35" />);
    expect(markup).not.toContain("@max-");
    expect(markup).not.toContain("text-value-xl");
    const skeleton = renderToStaticMarkup(<KpiTileSkeleton />);
    expect(skeleton).toContain("h-(--text-value-lg--line-height)");
    expect(skeleton).not.toContain("text-value-xl");
  });
});

describe("HeroValue of the hero (xl)", () => {
  const hero = (amount: string | null) =>
    renderToStaticMarkup(<HeroValue amount={amount} size="xl" tile />);
  const fit = (markup: string) => Number(FIT_IN_CQW_XL.exec(markup)?.[1]);

  it("writes every amount in the xl box, with the line of xl, and the R$ and the cents a step smaller as in lg", () => {
    for (const amount of ["129.90", "-99640.35", null]) {
      const markup = hero(amount);
      expect(markup).toContain("text-value-xl");
      expect(markup).toContain("h-(--text-value-xl--line-height)");
      expect(markup).not.toContain("text-value-lg");
    }
    expect(hero("129.90")).toContain("text-[0.56em]");
    expect(hero("129.90")).toContain("text-[0.72em]");
  });

  it("steps down for a nine-digit amount, as the tile does, and never under the floor", () => {
    const short = fit(hero("129.90"));
    const nine = fit(hero("1234567.89"));
    expect(nine).toBeLessThan(short);
    expect(hero("1234567.89")).toContain(
      "max(0.875rem, min(var(--text-value-xl)"
    );
    expect(fit(hero("-99640.35"))).toBeGreaterThan(nine);
  });

  it("is the same box for the hidden value, the missing one and the empty text", () => {
    const empty = renderToStaticMarkup(
      <HeroValue amount={null} emptyText="Sem números de hoje" size="xl" />
    );
    expect(empty).toContain("h-(--text-value-xl--line-height)");
    expect(empty).toContain("Sem números de hoje");
  });

  it("is a tile of its own: the hero marks it, and the skeleton of the hero has the xl box", () => {
    expect(tile({ hero: true })).toContain('data-kpi-hero=""');
    expect(tile({})).not.toContain("data-kpi-hero");
    const skeleton = renderToStaticMarkup(<KpiTileSkeleton hero />);
    expect(skeleton).toContain("h-(--text-value-xl--line-height)");
    expect(renderToStaticMarkup(<KpiTileSkeleton />)).toContain(
      "h-(--text-value-lg--line-height)"
    );
  });
});

describe("the title of a tile", () => {
  it("is a polite live region only when it follows a reading", () => {
    expect(tile({ titleLive: true })).toContain('aria-live="polite"');
    expect(tile({})).not.toContain("aria-live");
  });
});

describe("the strip of the tiles", () => {
  it("makes its cells and its skeletons give up the card only from 1280 px", () => {
    const skeleton = renderToStaticMarkup(<KpiTileSkeleton strip />);
    expect(skeleton).toContain("xl:ring-0");
    expect(renderToStaticMarkup(<KpiTileSkeleton />)).not.toContain(
      "xl:ring-0"
    );
  });
});

describe("HeroPercent", () => {
  it("is in the box of the amounts beside it, in the same size and weight, with the % a step smaller", () => {
    const markup = renderToStaticMarkup(<HeroPercent text="41,2%" />);
    expect(markup).toContain("font-semibold");
    expect(markup).toContain("text-value-lg");
    expect(markup).toContain(
      'data-kpi-value="">41<span class="-ml-[0.15em] [letter-spacing:-0.15em]" data-decimal-comma="">,</span>2<span'
    );
    expect(markup).toContain("text-[0.56em]");
  });

  it("writes the decimal comma against the digits and reads the same text", () => {
    const markup = renderToStaticMarkup(<HeroPercent text="41,2%" />);
    expect(textOf(markup)).toBe("41,2%");
    expect(markup).not.toContain("aria-label");
  });

  it("says a dash and a word for a screen reader when there is no percent, and writes a negative in red", () => {
    const none = renderToStaticMarkup(<HeroPercent text={null} />);
    expect(none).toContain("sem valor");
    expect(none).not.toContain("data-kpi-value");
    expect(renderToStaticMarkup(<HeroPercent text="-3,0%" />)).toContain(
      "text-destructive"
    );
    expect(renderToStaticMarkup(<HeroPercent text={"\u22123,0%"} />)).toContain(
      "text-destructive"
    );
    expect(renderToStaticMarkup(<HeroPercent text="3,0%" />)).not.toContain(
      "text-destructive"
    );
  });
});

const TEXT_BETWEEN_TAGS = />[^<]+</;

describe("KpiTileSkeleton", () => {
  it("draws the rows of the tile it stands for, out of the accessibility tree", () => {
    const markup = renderToStaticMarkup(<KpiTileSkeleton />);
    expect(markup).toContain('aria-hidden="true"');
    expect(markup).toContain("h-(--text-value-lg--line-height)");
    expect(markup).toContain("py-3");
  });

  it("has no text for a screen reader: the box is hidden and holds no words", () => {
    const markup = renderToStaticMarkup(<KpiTileSkeleton />);
    expect(markup.startsWith('<div aria-hidden="true"')).toBe(true);
    expect(markup.match(TEXT_BETWEEN_TAGS)).toBeNull();
  });
});

describe("DeltaChip", () => {
  const DELTA: KpiDelta = {
    against: "vs. 07/10 a 05/11",
    money: false,
    spoken: "subiu 30,0 por cento",
    text: "+30,0%",
    trend: "up",
  };
  const chip = (delta: KpiDelta = DELTA) =>
    renderToStaticMarkup(<DeltaChip delta={delta} />);

  it("keeps the arrow and the number in a pill of their own and the 'vs. …' after it, cut with an ellipsis when it does not fit", () => {
    const markup = chip();
    expect(markup).toMatch(PILL_THEN_AGAINST);
    expect(markup).toContain("min-w-0 truncate");
  });

  it("keeps the name of the chip on the whole, so the screen reader reads it once", () => {
    const markup = chip({
      ...DELTA,
      basis: "em relação a setembro (1 a 14/09)",
    });
    expect(markup).toContain(
      'aria-label="subiu 30,0 por cento em relação a setembro (1 a 14/09)"'
    );
    expect(markup.match(/aria-label=/g)).toHaveLength(1);
  });
});

describe("KpiTile in the strip of the Resultado", () => {
  it("gives up its own card only from 1280 px, where the strip is one card with four columns", () => {
    const cell = tile({ strip: true });
    expect(cell).toContain("xl:rounded-none");
    expect(cell).toContain("xl:ring-0");
    expect(tile({})).not.toContain("xl:ring-0");
    expect(KPI_STRIP).toContain("xl:grid-cols-4");
    expect(KPI_STRIP).toContain("xl:divide-x");
    expect(KPI_STRIP).not.toContain("min-[56.25rem]");
  });

  it("keeps a tile without a sparkline (the margin) to its text", () => {
    const markup = tile({ note: "Sem custo informado", strip: true });
    expect(markup).not.toContain("data-kpi-spark");
    expect(markup).toContain("Sem custo informado");
  });
});

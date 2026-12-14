import type { CSSProperties, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { cn } from "@/lib/utils";
import {
  BlockActionSkeleton,
  BlockSentenceSkeleton,
  BlockSkeleton,
  BlockValueSkeleton,
} from "./block-skeleton";
import {
  CardFrame,
  CardFrameFooter,
  CardFrameHeader,
  CardFramePanel,
} from "./card";
import { Skeleton } from "./skeleton";

const FIRST_BAR_CLASS = /<div class="([^"]*)" data-slot="skeleton"/;
const FRAME_BAR = "h-4 w-24 md:bg-border dark:md:bg-muted";

/** Frozen copy of the previous render of the block: the default of `BlockSkeleton` must stay equal to it, so no screen that reads shifts. The color of the title bar and of the foot bar is fixed in its own describe below, so the copy carries it. */
function BlockSkeletonBefore({
  children,
  className,
  foot = false,
  label,
  lines = 2,
  style,
}: {
  children?: ReactNode;
  className?: string;
  foot?: boolean;
  label: string;
  lines?: number;
  style?: CSSProperties | undefined;
}) {
  return (
    <CardFrame
      aria-busy="true"
      className={cn("min-w-0", className)}
      role="status"
      style={style}
    >
      <span className="sr-only">{label}</span>
      <CardFrameHeader>
        <Skeleton aria-hidden="true" className={FRAME_BAR} />
      </CardFrameHeader>
      <CardFramePanel>
        {children ?? (
          <>
            <Skeleton aria-hidden="true" className="h-8 w-40" />
            {Array.from({ length: lines }, (_, index) => (
              <Skeleton aria-hidden="true" className="h-4 w-full" key={index} />
            ))}
          </>
        )}
      </CardFramePanel>
      {foot ? (
        <CardFrameFooter>
          <Skeleton aria-hidden="true" className={FRAME_BAR} />
        </CardFrameFooter>
      ) : null}
    </CardFrame>
  );
}

const html = (node: ReactNode) => renderToStaticMarkup(node);

const HEIGHT_CLASS = /(?:^|:)(?:min-|max-)?h-/;
const WIDTH_CLASS = / w-\d+/;

/** The height classes (`h-*`, `min-h-*`, `max-h-*`, with their variants) of every `<div>`, split into the bars (`Skeleton`) and the boxes around them. */
function heightClasses(markup: string) {
  const bars: string[][] = [];
  const boxes: string[][] = [];
  for (const [tag, classes] of markup.matchAll(/<div class="([^"]*)"[^>]*>/g)) {
    const found = (classes ?? "")
      .split(" ")
      .filter((token) => HEIGHT_CLASS.test(token))
      .sort();
    const isBar = tag.includes('data-slot="skeleton"');
    if (found.length > 0) {
      (isBar ? bars : boxes).push(found);
    }
  }
  return { bars, boxes };
}

const barHeights = (node: ReactNode) => heightClasses(html(node)).bars;

const CASES: [string, Parameters<typeof BlockSkeleton>[0]][] = [
  ["the default (the value and 2 lines)", { label: "Carregando…" }],
  ["with foot", { foot: true, label: "Carregando…" }],
  ["with lines={2} and foot", { foot: true, label: "Carregando…", lines: 2 }],
  ["with lines={0}", { label: "Carregando…", lines: 0 }],
  ["with lines={4}", { label: "Carregando…", lines: 4 }],
  [
    "with className and style",
    {
      className: "min-h-[12.4375rem] md:min-h-[12.6875rem]",
      label: "Carregando…",
      style: { minHeight: "calc(12.6875rem - 123px + 150px)" },
    },
  ],
];

describe("BlockSkeleton draws what it drew in the Início", () => {
  it.each(CASES)("is character for character the same %s", (_name, props) => {
    expect(html(<BlockSkeleton {...props} />)).toBe(
      html(<BlockSkeletonBefore {...props} />)
    );
  });

  it("is the same with children in the panel, the way the rhythm uses it", () => {
    expect(
      html(
        <BlockSkeleton foot label="Carregando o ritmo…">
          <div className="min-w-0">
            <BlockValueSkeleton />
          </div>
        </BlockSkeleton>
      )
    ).toBe(
      html(
        <BlockSkeletonBefore foot label="Carregando o ritmo…">
          <div className="min-w-0">
            <Skeleton aria-hidden="true" className="h-8 w-40" />
          </div>
        </BlockSkeletonBefore>
      )
    );
    const bars = (
      <>
        <Skeleton aria-hidden="true" className="h-4 w-full" />
        <Skeleton aria-hidden="true" className="h-9 w-32" />
      </>
    );
    expect(
      html(<BlockSkeleton label="Carregando…">{bars}</BlockSkeleton>)
    ).toBe(
      html(
        <BlockSkeletonBefore label="Carregando…">{bars}</BlockSkeletonBefore>
      )
    );
  });

  it("fails the comparison when the panel carries a bar of another height", () => {
    const before = html(<BlockSkeletonBefore label="Carregando…" />);
    expect(html(<BlockSkeleton label="Carregando…" />)).toBe(before);
    const taller = (
      <BlockSkeleton label="Carregando…">
        <Skeleton aria-hidden="true" className="h-9 w-40" />
      </BlockSkeleton>
    );
    expect(html(taller)).not.toBe(before);
  });

  it("keeps the status role, the busy mark and the sentence for the screen reader only", () => {
    const out = html(<BlockSkeleton label="Carregando a meta…" />);
    expect(out).toContain('role="status"');
    expect(out).toContain('aria-busy="true"');
    expect(out).toContain('<span class="sr-only">Carregando a meta…</span>');
  });
});

describe("the title line", () => {
  it("puts the title bar in the 20 px line of the real title only when asked", () => {
    const plain = html(<BlockSkeleton label="Carregando…" />);
    const line = html(<BlockSkeleton label="Carregando…" titleLine />);
    expect(plain).not.toContain("h-5 items-center");
    expect(line).toContain('<div class="flex h-5 items-center">');
    expect(line.replace('<div class="flex h-5 items-center">', "")).not.toBe(
      plain
    );
  });
});

describe("the color of the title bar", () => {
  const titleBar = (markup: string) => FIRST_BAR_CLASS.exec(markup)?.[1] ?? "";

  it("takes --border over the frame from 760 px and keeps --muted in the dark frame and in the simple card", () => {
    for (const props of [{}, { titleLine: true }]) {
      const tokens = titleBar(
        html(<BlockSkeleton label="Carregando…" {...props} />)
      ).split(" ");
      expect(tokens).toContain("bg-muted");
      expect(tokens).toContain("md:bg-border");
      expect(tokens).toContain("dark:md:bg-muted");
      expect(tokens).toContain("h-4");
      expect(tokens).toContain("w-24");
    }
  });
});

describe("the color of the foot bar", () => {
  const bars = (markup: string) =>
    [...markup.matchAll(/<div class="([^"]*)" data-slot="skeleton"/g)].map(
      (match) => (match[1] ?? "").split(" ")
    );

  it("takes --border over the frame from 760 px and keeps --muted in the dark frame, like the title bar", () => {
    const all = bars(html(<BlockSkeleton foot label="Carregando…" />));
    const foot = all.at(-1) ?? [];
    expect(foot).toContain("bg-muted");
    expect(foot).toContain("md:bg-border");
    expect(foot).toContain("dark:md:bg-muted");
    expect(foot).toContain("h-4");
    expect(foot).toContain("w-24");
    expect(foot).toEqual(all[0]);
  });

  it("puts the frame color only on the two bars that sit on the frame: the value and the lines of the panel keep --muted", () => {
    const out = html(<BlockSkeleton foot label="Carregando…" />);
    expect(out.match(/md:bg-border/g)).toHaveLength(2);
    expect(
      html(<BlockSkeleton label="Carregando…" />).match(/md:bg-border/g)
    ).toHaveLength(1);
  });
});

describe("the pieces of the panel", () => {
  it("are bars out of the reading order with the heights of what they stand for", () => {
    const value = html(<BlockValueSkeleton />);
    const action = html(<BlockActionSkeleton />);
    for (const piece of [value, action]) {
      expect(piece).toContain('aria-hidden="true"');
      expect(piece).toContain('data-slot="skeleton"');
    }
    expect(value).toContain("h-8 w-40");
    expect(action).toContain("h-ctl-lg w-32 md:h-ctl-md");
  });

  it("keeps the box of the two lines of the sentence until its one line fits", () => {
    const sentence = html(<BlockSentenceSkeleton />);
    expect(sentence).toContain('aria-hidden="true"');
    expect(sentence).toContain("@container");
    expect(sentence).toContain("@min-[19.875rem]:min-h-4.5 min-h-9");
    expect(sentence).toContain("h-4 w-full");
  });

  it("with oneLine keeps the 18 px box of one line at every width, with no container query", () => {
    const sentence = html(<BlockSentenceSkeleton oneLine />);
    expect(sentence).toContain("min-h-4.5");
    expect(sentence).not.toContain("min-h-9");
    expect(sentence).not.toContain("@container");
    expect(sentence).toContain('aria-hidden="true"');
    expect(heightClasses(sentence).bars).toEqual([["h-4"]]);
  });

  it("without oneLine draws exactly what it drew before the parameter", () => {
    expect(html(<BlockSentenceSkeleton />)).toBe(
      '<div class="@container"><div class="@min-[19.875rem]:min-h-4.5 min-h-9"><div class="animate-pulse rounded-md bg-muted h-4 w-full" data-slot="skeleton" aria-hidden="true"></div></div></div>'
    );
  });
});

describe("the height class of each bar", () => {
  it("is h-8 for the value", () => {
    expect(barHeights(<BlockValueSkeleton />)).toEqual([["h-8"]]);
  });

  it("is h-ctl-lg, then md:h-ctl-md, for the action", () => {
    expect(barHeights(<BlockActionSkeleton />)).toEqual([
      ["h-ctl-lg", "md:h-ctl-md"],
    ]);
  });

  it("is h-ctl-sm, the height of the small link, for the action of kind link, and leaves the default as it was", () => {
    expect(barHeights(<BlockActionSkeleton kind="link" />)).toEqual([
      ["h-ctl-sm"],
    ]);
    expect(html(<BlockActionSkeleton kind="link" />)).toContain(
      "md:bg-border dark:md:bg-muted"
    );
    expect(html(<BlockActionSkeleton />)).not.toContain("md:bg-border");
    expect(html(<BlockActionSkeleton kind="button" />)).toBe(
      html(<BlockActionSkeleton />)
    );
    expect(html(<BlockActionSkeleton />)).toBe(
      '<div class="animate-pulse rounded-md bg-muted h-ctl-lg w-32 md:h-ctl-md" data-slot="skeleton" aria-hidden="true"></div>'
    );
  });

  it("is h-4 for the sentence, inside a box of min-h-9 that falls to min-h-4.5 from 19.875 rem", () => {
    const { bars, boxes } = heightClasses(html(<BlockSentenceSkeleton />));
    expect(bars).toEqual([["h-4"]]);
    expect(boxes).toEqual([["@min-[19.875rem]:min-h-4.5", "min-h-9"]]);
  });

  it("is h-4 for the title, h-8 for the value and h-4 for each line of the block", () => {
    expect(barHeights(<BlockSkeleton label="Carregando…" />)).toEqual([
      ["h-4"],
      ["h-8"],
      ["h-4"],
      ["h-4"],
    ]);
    expect(
      barHeights(<BlockSkeleton label="Carregando…" lines={0} titleLine />)
    ).toEqual([["h-4"], ["h-8"]]);
  });

  it("is h-4 for the bar of the foot", () => {
    expect(
      barHeights(<BlockSkeleton foot label="Carregando…" lines={1} />)
    ).toEqual([["h-4"], ["h-8"], ["h-4"], ["h-4"]]);
  });

  it("is told from a bar of another height, and only by the height class", () => {
    const widened = (markup: string) => {
      const out = markup.replace(WIDTH_CLASS, " w-99");
      expect(out).not.toBe(markup);
      return out;
    };
    const value = html(<BlockValueSkeleton />);
    expect(heightClasses(value.replace("h-8", "h-9")).bars).not.toEqual([
      ["h-8"],
    ]);
    expect(heightClasses(widened(value)).bars).toEqual([["h-8"]]);
    const action = html(<BlockActionSkeleton />);
    expect(
      heightClasses(action.replace("md:h-ctl-md", "md:h-9")).bars
    ).not.toEqual([["h-ctl-lg", "md:h-ctl-md"]]);
    expect(heightClasses(widened(action)).bars).toEqual(
      heightClasses(action).bars
    );
    const title = html(<BlockSkeleton label="Carregando…" />);
    expect(
      heightClasses(title.replace("h-4 w-24", "h-5 w-24")).bars[0]
    ).not.toEqual(["h-4"]);
    expect(heightClasses(widened(title)).bars).toEqual(
      heightClasses(title).bars
    );
  });
});

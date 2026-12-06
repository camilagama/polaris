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

/** The component as it was in `home/home-parts.tsx` before it moved here: the render of the new one must stay equal to it. */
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
        <Skeleton aria-hidden="true" className="h-4 w-24" />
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
          <Skeleton aria-hidden="true" className="h-4 w-24" />
        </CardFrameFooter>
      ) : null}
    </CardFrame>
  );
}

const html = (node: ReactNode) => renderToStaticMarkup(node);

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

  it("fails the comparison when a height class changes", () => {
    const now = html(<BlockSkeleton foot label="Carregando…" />);
    const before = html(<BlockSkeletonBefore foot label="Carregando…" />);
    expect(now).toBe(before);
    for (const [from, to] of [
      ["h-8 w-40", "h-9 w-40"],
      ['h-4 w-full"', 'h-5 w-full"'],
      ["h-4 w-24", "h-5 w-24"],
    ] as const) {
      expect(now.replace(from, to)).not.toBe(before);
    }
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
});

import type { CSSProperties, ReactNode } from "react";
import { cn } from "@/lib/utils";
import {
  CardFrame,
  CardFrameFooter,
  CardFrameHeader,
  CardFramePanel,
} from "@/ui/card";
import { Skeleton } from "@/ui/skeleton";

/**
 * The title bar and the bar of the foot sit on the frame from 760 px, and the frame is `--frame`, which in the light theme
 * is the same color as `--muted`, so both bars take `--border` there (the same 16 px by 96 px); the dark frame is the page color,
 * where `--muted` already stands out. Under 760 px the title bar is on the `--card` of the simple card and stays `--muted`;
 * the foot is not there. The link of the header (`BlockActionSkeleton` kind "link") sits on the frame too and takes the same fill.
 */
const FRAME_FILL_CLASS = "md:bg-border dark:md:bg-muted";
const FRAME_BAR_CLASS = `h-4 w-24 ${FRAME_FILL_CLASS}`;

/**
 * The big figure of a block (the line of 32 px that carries the sum or the count): a 32 px bar, 160 px wide.
 */
function BlockValueSkeleton() {
  return <Skeleton aria-hidden="true" className="h-8 w-40" />;
}

/**
 * A line of text in the panel, the height of the letter (16 px) and the width of the panel.
 */
function BlockLineSkeleton() {
  return <Skeleton aria-hidden="true" className="h-4 w-full" />;
}

/**
 * The supporting sentence of a card (13 px letter, 18 px line): the box keeps the two lines the sentence takes while the
 * panel is narrower than the sentence's one line (19.875 rem), and one line from there, with the bar of one line at the top.
 * `oneLine` is for a sentence that always takes one line (the plan's): the box is the 18 px of one line at every width.
 */
function BlockSentenceSkeleton({ oneLine = false }: { oneLine?: boolean }) {
  if (oneLine) {
    return (
      <div className="min-h-4.5">
        <Skeleton aria-hidden="true" className="h-4 w-56 max-w-full" />
      </div>
    );
  }
  return (
    <div className="@container">
      <div className="@min-[19.875rem]:min-h-4.5 min-h-9">
        <Skeleton aria-hidden="true" className="h-4 w-full" />
      </div>
    </div>
  );
}

type BlockActionSkeletonKind = "button" | "link";

const ACTION_CLASS: Record<BlockActionSkeletonKind, string> = {
  button: "h-ctl-lg w-32 md:h-ctl-md",
  link: `h-ctl-sm w-32 ${FRAME_FILL_CLASS}`,
};

/**
 * The line that closes a panel with its action. "button" is the button of the card, 40 px tall under `md` and 32 px (a
 * medium control) from it, 128 px wide. "link" is the link that looks like a small button in the header of a card
 * (`LinkButton` size `sm`): the height of that control (`h-ctl-sm`), 128 px wide, with the fill of the bars on the frame.
 * "button" stays in the panel, on the `--card`, and keeps `bg-muted`.
 */
function BlockActionSkeleton({
  kind = "button",
}: {
  kind?: BlockActionSkeletonKind;
}) {
  return <Skeleton aria-hidden="true" className={ACTION_CLASS[kind]} />;
}

/**
 * The block while it reads: its shape in `Skeleton` (the title on the frame, the rest in the panel and, with `foot`,
 * the line of the foot), the sentence only for the screen reader. Under 760 px it is the simple card.
 * Heights: title bar 16 px (96 px wide), then the value (32 px) and `lines` text lines (16 px each), the foot bar 16 px
 * (96 px wide). `children` replaces the value and the lines for a block that measures its own panel.
 */
function BlockSkeleton({
  children,
  className,
  foot = false,
  label,
  lines = 2,
  style,
  titleLine = false,
}: {
  /** What stands in the panel instead of the bar and the lines (a block that measures its own panel). */
  children?: ReactNode;
  className?: string;
  foot?: boolean;
  label: string;
  lines?: number;
  style?: CSSProperties | undefined;
  /** The title bar sits in the 20 px line of the real title (under `md`, where the header has no taller content of its own). */
  titleLine?: boolean;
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
        {titleLine ? (
          <div className="flex h-5 items-center">
            <Skeleton aria-hidden="true" className={FRAME_BAR_CLASS} />
          </div>
        ) : (
          <Skeleton aria-hidden="true" className={FRAME_BAR_CLASS} />
        )}
      </CardFrameHeader>
      <CardFramePanel>
        {children ?? (
          <>
            <BlockValueSkeleton />
            {Array.from({ length: lines }, (_, index) => (
              <BlockLineSkeleton key={index} />
            ))}
          </>
        )}
      </CardFramePanel>
      {foot ? (
        <CardFrameFooter>
          <Skeleton aria-hidden="true" className={FRAME_BAR_CLASS} />
        </CardFrameFooter>
      ) : null}
    </CardFrame>
  );
}

export {
  BlockActionSkeleton,
  BlockSentenceSkeleton,
  BlockSkeleton,
  BlockValueSkeleton,
};

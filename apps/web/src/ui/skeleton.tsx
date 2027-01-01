import type * as React from "react";
import { cn } from "@/lib/utils";

/* Polaris v5.1: a pulse of the muted color. Tailwind's `pulse` moves only the opacity and the base stops every animation under
   `prefers-reduced-motion`. */
function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      className={cn("animate-pulse rounded-md bg-muted", className)}
      data-slot="skeleton"
      {...props}
    />
  );
}

type RowSkeletonMark = "circle" | "circle-from-360" | "none" | "photo";

const MARK_CLASS: Record<Exclude<RowSkeletonMark, "none">, string> = {
  circle: "size-9 shrink-0 rounded-full max-[17.5rem]:hidden",
  "circle-from-360":
    "@max-[17.9rem]:hidden hidden size-8 shrink-0 rounded-full min-[22.5rem]:block md:size-9",
  photo: "-my-0.5 shrink-0 rounded-md",
};

/* The box of the 40 px thumbnail (`Thumbnail`), set inline as it is there: it does not grow with the browser font. */
const PHOTO_STYLE = { height: 40, width: 40 };

const GAP_CLASS: Record<RowSkeletonMark, string> = {
  circle: "gap-3",
  "circle-from-360": "gap-2 md:gap-3",
  none: "gap-3",
  photo: "gap-3",
};

/**
 * The ghost of one list row, with the heights of the real one (name 16 px, support line 14 px, mark 36 px), so a list
 * that loads does not jump when the data arrives. `mark` is what leads the rows that have one: "circle" leaves in a
 * window under 17.5 rem, as the circle of initials does; "photo" is the 40 px square of a product thumbnail, which
 * stays at every width and keeps that size whatever the browser font, as the thumbnail does; its negative margin takes
 * back the 0.125 rem each side that the ghost row pads more than the real one, so both are as tall; "circle-from-360"
 * draws it only from 360 px, 32 px wide with an 8 px gap and 36 px with a 12 px gap from 760 px, and not at all in a
 * container narrower than 17.9 rem, as the history row does. The skeleton row is that container (a container query
 * needs one above the circle); it sits inside the list's side padding, so it measures that padding less than the
 * real `li`; "none" for a row with no mark.
 * `value` is the bar of the figure that closes the row on the right. `chevron` keeps the room of the 16 px arrow the real
 * row draws after its figure (and the gap before it), so the bar ends where the figure will.
 */
function RowSkeleton({
  chevron = false,
  mark = "circle",
  value = false,
}: {
  chevron?: boolean;
  mark?: RowSkeletonMark;
  value?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex items-center",
        mark === "circle-from-360" && "@container",
        GAP_CLASS[mark]
      )}
      data-slot="row-skeleton"
    >
      {mark === "none" ? null : (
        <Skeleton
          className={MARK_CLASS[mark]}
          style={mark === "photo" ? PHOTO_STYLE : undefined}
        />
      )}
      <div className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)] gap-1.5">
        <Skeleton className="h-4 w-40 max-w-full" />
        <Skeleton className="h-3.5 w-56 max-w-full" />
      </div>
      {value ? <Skeleton className="h-4 w-16 shrink-0" /> : null}
      {value && chevron ? (
        <span aria-hidden="true" className="size-4 shrink-0" />
      ) : null}
    </div>
  );
}

/** The ghost of the 40 px thumbnail that leads a row: it keeps that size whatever the browser font, as the thumbnail does. */
function ThumbnailSkeleton() {
  return <Skeleton className="shrink-0 rounded-md" style={PHOTO_STYLE} />;
}

/**
 * The ghost of the name of a row over its support line, with the boxes of the real ones: 20 px with a bar of 16 px and,
 * with no gap, 18 px with a bar of 14 px (`LineSkeleton`).
 */
function NameSupportSkeleton() {
  return (
    <div className="min-w-0 flex-1">
      <div className="flex h-5 items-center">
        <Skeleton className="h-4 w-40 max-w-full" />
      </div>
      <LineSkeleton width="two-thirds" />
    </div>
  );
}

const LABELED_VALUE_CLASS = {
  figure: { bar: "h-4 w-10", box: "flex h-6 items-center" },
  text: { bar: "h-3.5 w-16 max-w-full", box: "flex h-4.5 items-center" },
} as const;

/**
 * The ghost of one `LabeledValue`: the label in a box of 18 px with a bar of 12 px and, 2 px under it, the value.
 * `value` is the line of the real one: "figure" is the 24 px of a figure in `text-value-md`, "text" the 18 px of the
 * support text the list inherits.
 */
function LabeledValueSkeleton({
  value = "text",
}: {
  value?: keyof typeof LABELED_VALUE_CLASS;
}) {
  return (
    <div className="grid min-w-0 content-start gap-0.5">
      <div className="flex h-4.5 items-center">
        <Skeleton className="h-3 w-16 max-w-full" />
      </div>
      <div className={LABELED_VALUE_CLASS[value].box}>
        <Skeleton className={LABELED_VALUE_CLASS[value].bar} />
      </div>
    </div>
  );
}

/**
 * The ghost of the three buttons of a stock row, as one bar. Its container is the row: under 18.5 rem the real buttons
 * stack (three of 2.75 rem and two gaps of 0.5 rem); from 48 rem in a window of 760 px or more the strip is as wide as
 * its buttons, at the right end, and one step taller.
 */
function ButtonStripSkeleton() {
  return (
    <Skeleton className="@max-[18.499rem]:h-[9.25rem] h-ctl-sm w-full md:@3xl:h-ctl-md md:@3xl:w-56 md:@3xl:justify-self-end" />
  );
}

type LineSkeletonWidth = "fixed" | "two-thirds";

const LINE_WIDTH_CLASS: Record<LineSkeletonWidth, string> = {
  fixed: "w-48",
  "two-thirds": "w-2/3",
};

/**
 * The ghost of one support line (`SUPPORT_CLASS`, 13 px over an 18 px line): a box 18 px tall, the line's own height, with
 * a bar of 14 px inside, so the line that replaces it does not move what is below. It stands for a line that may not exist
 * (the empty list of copies, the history of a target that never changed), the most common state. `width` is "fixed"
 * (12 rem) or "two-thirds" of the box; the box is `aria-hidden`, so the block names the wait once.
 */
function LineSkeleton({ width = "fixed" }: { width?: LineSkeletonWidth }) {
  return (
    <div
      aria-hidden="true"
      className="flex h-4.5 items-center"
      data-slot="line-skeleton"
    >
      <Skeleton className={cn("h-3.5", LINE_WIDTH_CLASS[width])} />
    </div>
  );
}

/**
 * The ghost of the lines of a note inside a card (the list of rules, of targets) while its read is open: three bars of
 * 14 px, two-thirds, half and a third of the width, 8 px apart, 58 px in all. The note that holds them keeps its own
 * minimum height, so the list or the empty text that replaces them does not move the screen. The box is `aria-hidden`:
 * the note says the wait once.
 */
function NoteLinesSkeleton() {
  return (
    <div
      aria-hidden="true"
      className="grid gap-2"
      data-slot="note-lines-skeleton"
    >
      <Skeleton className="h-3.5 w-2/3" />
      <Skeleton className="h-3.5 w-1/2" />
      <Skeleton className="h-3.5 w-1/3" />
    </div>
  );
}

/**
 * The ghost of one line of a split by share (the name over the bar of its share): a box at least 44 px tall with 8 px
 * of padding above and below and none at the sides (the real line pulls its 4 px of side padding out with a negative
 * margin, so its text starts at the same edge), the name as a bar of 20 px, 6 px under it the bar of 8 px. The real
 * line has the same box and a name of one line; a name that wraps makes it taller and the list only grows downwards.
 * Inside a container under 20 rem the real line stacks the share and the amount under the name, so a third bar of 20 px
 * (2 px under the name, to the right) makes the ghost as tall as it. The list that holds the lines is `aria-hidden`, so
 * the block names the wait once, and its parent is the `@container` that decides.
 */
function ShareRowSkeleton() {
  return (
    <div className="grid min-h-11 gap-1.5 py-2" data-slot="share-row-skeleton">
      <Skeleton className="h-5 w-2/3" />
      <Skeleton className="-mt-1 ml-auto @min-[20rem]:hidden h-5 w-1/3" />
      <Skeleton className="h-2 w-full rounded-full" />
    </div>
  );
}

const PROFILE_ROW_CLASS = {
  count:
    "flex h-4.5 items-center min-[40rem]:col-span-2 min-[40rem]:row-start-2",
  head: "grid min-w-0 flex-1 gap-0.5 min-[40rem]:grid-cols-[minmax(0,auto)_max-content] min-[40rem]:justify-start min-[40rem]:gap-x-3",
  mark: "size-9 shrink-0 rounded-md",
  name: "flex h-5 items-center min-[40rem]:col-start-1 min-[40rem]:row-start-1",
  root: "flex flex-wrap items-start gap-3",
  rule: "grid basis-full gap-2 border-t pt-3 min-[40rem]:ml-12",
  ruleValues: "grid gap-x-3 gap-y-2 min-[30rem]:grid-cols-3",
  status:
    "mt-0.5 flex h-5 items-center min-[40rem]:col-start-2 min-[40rem]:row-start-1 min-[40rem]:mt-0 min-[40rem]:self-center",
  value: "grid min-w-0 content-start gap-0.5",
} as const;

/**
 * The ghost of one payment profile row (Formas de receber) in its smallest valid state: the head and one rule. The
 * head is the 36 px square mark and, beside it, the name (a 20 px box with a bar of 14 px), the count of rules (an
 * 18 px box with a bar of 12 px) and the status badge (20 px); under 40 rem the three stack, 64 px in all, the badge
 * on a third line 2 px below the count, and from 40 rem the badge sits beside the name and the head is 40 px. Under
 * it comes one rule, as the real one: a 1 px rule, 12 px of air, the title (20 px), 8 px, and the three values (an
 * 18 px label over an 18 px value, 2 px apart), stacked under 30 rem (130 px) and in three columns from it (38 px);
 * from 40 rem the rule block is indented 48 px, as the real one is. The row is 247 px of content under 40 rem and 131
 * px from 40 rem, the 12 px gap between the head and the rule included. A profile with more rules grows downwards:
 * that is not measured. `RowSkeleton` does not serve here: its two bars centered on a 36 px mark are not a
 * head with a badge and a rule block. The box is `aria-hidden`: the list names the wait once.
 */
function ProfileRowSkeleton() {
  return (
    <div
      aria-hidden="true"
      className={PROFILE_ROW_CLASS.root}
      data-slot="profile-row-skeleton"
    >
      <Skeleton className={PROFILE_ROW_CLASS.mark} />
      <div className={PROFILE_ROW_CLASS.head}>
        <div className={PROFILE_ROW_CLASS.name}>
          <Skeleton className="h-3.5 w-40 max-w-full" />
        </div>
        <div className={PROFILE_ROW_CLASS.count}>
          <Skeleton className="h-3 w-16" />
        </div>
        <div className={PROFILE_ROW_CLASS.status}>
          <Skeleton className="h-5 w-12 rounded-full" />
        </div>
      </div>
      <div className={PROFILE_ROW_CLASS.rule}>
        <div className="flex h-5 items-center">
          <Skeleton className="h-3.5 w-48 max-w-full" />
        </div>
        <div className={PROFILE_ROW_CLASS.ruleValues}>
          {["settlement", "processing", "anticipation"].map((slot) => (
            <div className={PROFILE_ROW_CLASS.value} key={slot}>
              <div className="flex h-4.5 items-center">
                <Skeleton className="h-3 w-20" />
              </div>
              <div className="flex h-4.5 items-center">
                <Skeleton className="h-3.5 w-16" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * The ghost of one row of the list of categories (name over a strip with the "Atualizada em" line, after the state badge
 * on the rows that show one, and the "…" menu at the end): the name as a bar of 14 px in a box of 20 px, 4 px of gap, the
 * strip, and at the end the square of the menu, `size-ctl-md`. With `stateBadge` the strip is 20 px (the badge as a bar
 * of 20 px and the support line as a bar of 14 px, both centered, the real 18 px support line fitting), 44 px of content:
 * with the list's 12 px of padding above and below and the 1 px rule, the 69 px of the real row (68 the last, with no
 * rule). Without it the strip is the 18 px of the support line and the row is 67 px (66 the last). A name that wraps or a
 * row with a second support line makes the real one taller and the list only grows downwards. It is not
 * `MenuRowSkeleton` (one bar, 56 px): the category row has the strip under the name. The list that holds the rows is
 * `aria-hidden`, so the block names the wait once.
 */
function CategoryRowSkeleton({ stateBadge = true }: { stateBadge?: boolean }) {
  return (
    <div
      className="flex items-center justify-between gap-3"
      data-slot="category-row-skeleton"
    >
      <div className="grid min-w-0 flex-1 gap-1">
        <div className="flex h-5 items-center">
          <Skeleton className="h-3.5 w-1/3" />
        </div>
        <div
          className={
            stateBadge
              ? "flex h-5 items-center gap-2"
              : "flex h-4.5 items-center"
          }
        >
          {stateBadge ? <Skeleton className="h-5 w-14 rounded-full" /> : null}
          <Skeleton className="h-3.5 w-32 max-w-full" />
        </div>
      </div>
      <Skeleton className="size-ctl-md shrink-0" />
    </div>
  );
}

/**
 * The ghost of one row of a list whose rows end in the "…" menu (the expense categories): the name as a bar of 14 px and, at the
 * end, the square of the menu, with the size of the menu's button (32 px with a mouse, 36 with touch), which sets the
 * height of the row. The list's own padding above and below makes the 56 px (60 with touch) of the real row with a name
 * of one line; a name that wraps makes it taller and the list only grows downwards. The list that holds the rows is
 * `aria-hidden`, so the block names the wait once.
 */
function MenuRowSkeleton() {
  return (
    <div
      className="flex items-center justify-between gap-3"
      data-slot="menu-row-skeleton"
    >
      <Skeleton className="h-3.5 w-1/3" />
      <Skeleton className="size-ctl-md shrink-0" />
    </div>
  );
}

/**
 * The ghost of a highlighted line with its period under it (the best day, then the span it covers): two bars, the heights of the line and of the period.
 * `reserveTwoLines` keeps the box of a line that takes two lines under 22.5 rem, as the real one does.
 */
function TotalSkeleton({
  reserveTwoLines = false,
}: {
  reserveTwoLines?: boolean;
}) {
  return (
    <div className="grid gap-1.5" data-slot="total-skeleton">
      <div
        className={
          reserveTwoLines ? "min-h-12 min-[22.5rem]:min-h-6" : undefined
        }
      >
        <Skeleton className="h-6 w-56 max-w-full" />
      </div>
      <Skeleton className="h-4 w-24" />
    </div>
  );
}

/**
 * The ghost of one line of a ranking: the miniature, and beside it the name over the bar. Under 20.75 rem of the line's
 * own width the name takes two lines (as the real one wraps), so the miniature spans three rows instead of two.
 */
function RankingRowSkeleton() {
  return (
    <div
      className="@container grid min-w-0 flex-1 border-t first:border-t-0"
      data-slot="ranking-row-skeleton"
    >
      <div className="grid min-h-12 grid-cols-[2rem_minmax(0,1fr)] content-center items-center gap-x-2 gap-y-1 py-2">
        <Skeleton className="@min-[20.75rem]:row-span-2 row-span-3 size-8 rounded-md" />
        <Skeleton className="h-5 w-2/3" />
        <Skeleton className="@min-[20.75rem]:hidden h-5 w-1/2" />
        <Skeleton className="h-1.5 w-full" />
      </div>
    </div>
  );
}

/**
 * The ghost of one limit of the plan (the name, how much of it the store uses, and the meter), as the real row is laid
 * out: under 640 px the name and the figure share a line of 20 px and the meter, 4 px tall, sits 6 px under it (30 px
 * in all); from 640 px the three share one line of 20 px, the meter in the middle. The box and its bars are
 * `aria-hidden`: the block names the wait once.
 */
function MeterRowSkeleton() {
  return (
    <div
      aria-hidden="true"
      className="grid grid-cols-[minmax(0,1fr)_minmax(0,auto)] items-center gap-x-3 gap-y-1.5 sm:grid-cols-[minmax(0,10rem)_minmax(0,1fr)_7rem]"
      data-slot="meter-row-skeleton"
    >
      <Skeleton
        aria-hidden="true"
        className="h-5 w-28 max-w-full sm:col-start-1 sm:row-start-1"
      />
      <Skeleton
        aria-hidden="true"
        className="h-5 w-16 justify-self-end sm:col-start-3 sm:row-start-1"
      />
      <Skeleton
        aria-hidden="true"
        className="col-span-2 h-1 rounded-full sm:col-span-1 sm:col-start-2 sm:row-start-1"
      />
    </div>
  );
}

type TotalValueSkeletonSize = "summary" | "row";

const TOTAL_VALUE_CLASS: Record<
  TotalValueSkeletonSize,
  { bar: string; box: string }
> = {
  row: { bar: "h-4 w-full", box: "h-5" },
  summary: { bar: "h-5 w-28", box: "h-6" },
};

/**
 * The ghost of the figure of a total line, in the box of the line the real figure sits in so the line does not move when it
 * comes. "summary" is the figure of a summary above a plot: a 24 px box with a bar of 20 px, 112 px wide. "row" is the
 * figure of a row of a table of totals: a 20 px box with a bar of 16 px as wide as the cell. It is not `LineSkeleton` (a
 * support line of 18 px) nor `BlockValueSkeleton` (the 32 px figure of a block). The box is `aria-hidden`: the screen that
 * reads names the wait once.
 */
function TotalValueSkeleton({
  size = "row",
}: {
  size?: TotalValueSkeletonSize;
}) {
  const { bar, box } = TOTAL_VALUE_CLASS[size];
  return (
    <span
      aria-hidden="true"
      className={cn("flex items-center", box)}
      data-slot="total-value-skeleton"
    >
      <Skeleton className={bar} />
    </span>
  );
}

/**
 * The ghost of one image of a product in the list of its images: the miniature of 72 px with the 12 px of breath the
 * real row has around it (96 px in all), and beside it the bars of the name (20 px) and of the size line (14 px). While
 * the row is narrower than 21.125 rem the real row's name and its three buttons no longer share a line, and the row is
 * 104 px: the box keeps that until the line fits. The skeleton is that container (a container query needs one above the
 * box). It stands for the row of an image with no variant tied to it and with no "Capa" badge, the most common; a row
 * that says "Associada a N variantes" is 10 px taller, and the list only grows downwards, as the last part of the
 * panel. The box and its bars are `aria-hidden`: the panel names the wait once.
 */
function ImageRowSkeleton() {
  return (
    <div className="@container" data-slot="image-row-skeleton">
      <div
        aria-hidden="true"
        className="grid @min-[21.125rem]:min-h-0 min-h-26 grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-3 p-3"
      >
        <Skeleton aria-hidden="true" className="size-18" />
        <div className="grid min-w-0 gap-1.5">
          <Skeleton aria-hidden="true" className="h-5 w-32 max-w-full" />
          <Skeleton aria-hidden="true" className="h-3.5 w-48 max-w-full" />
        </div>
      </div>
    </div>
  );
}

/**
 * The ghost of the pair a legend item ends with, the value and the share (two bars of 16 px, 64 and 32 px wide), for
 * the item whose dot and name are real. It stands in the item's own line, so at the default letter size the item is as
 * tall as the real one; the bars are `aria-hidden`, the list that holds the item names the wait once.
 */
function LegendFiguresSkeleton() {
  return (
    <>
      <Skeleton aria-hidden="true" className="h-4 w-16" />
      <Skeleton aria-hidden="true" className="h-4 w-8" />
    </>
  );
}

type SectionHelpLength = "short" | "long";

const HELP_WRAP_CLASS: Record<SectionHelpLength, string> = {
  long: "@max-[20.6rem]:flex hidden h-4.5 items-center",
  short: "@max-[17.9rem]:flex hidden h-4.5 items-center",
};

/**
 * The ghost of the head of a section inside a panel: the title (a bar of 20 px, the height of its line) and, 2 px under it,
 * the help sentence in a box of 18 px with a bar of 14 px. `help` says how long the real sentence is: a "short" one (about
 * 50 characters) takes a second line only under 17.9 rem of the head's own width, a "long" one (about 57) under 20.6 rem,
 * where the box gains a second line of 18 px, as the sentence wraps. The widths are the natural widths of the two sentences
 * of the variants panel (287 and 330 px at 13 px) on a head of whole pixels; a sentence that changes needs them measured
 * again. The head is the container the query reads. The box is `aria-hidden`: the panel names the wait once.
 */
function SectionHeadSkeleton({ help }: { help: SectionHelpLength }) {
  return (
    <div
      aria-hidden="true"
      className="@container grid gap-0.5"
      data-slot="section-head-skeleton"
    >
      <Skeleton className="h-5 w-40" />
      <div>
        <div className="flex h-4.5 items-center">
          <Skeleton className="h-3.5 w-full" />
        </div>
        <div className={HELP_WRAP_CLASS[help]}>
          <Skeleton className="h-3.5 w-1/3" />
        </div>
      </div>
    </div>
  );
}

/**
 * The ghost of a field with its label (a text field in a form): the label in a box of 19.25 px (14 px over a tight line)
 * with a bar of 14 px, 6 px under it the field, 32 px tall and 44 px on a touch screen, as the input group is. `action`
 * adds the button that saves it, a small one at the right end 12 px below, 28 px tall and 32 px on a touch screen. `hint`
 * adds the help line the real field has under the control, an 18 px box 6 px below it (`LineSkeleton`). `tall` swaps the
 * one-line control for the box of a long text, 3 rows: 80 px, 90 px on a touch screen (16 px text). The box is
 * `aria-hidden`: the panel that holds it names the wait once.
 */
function FieldSkeleton({
  action = false,
  hint = false,
  tall = false,
}: {
  action?: boolean;
  hint?: boolean;
  tall?: boolean;
}) {
  return (
    <div aria-hidden="true" className="grid gap-3" data-slot="field-skeleton">
      <div className="grid gap-1.5">
        <div className="flex h-[1.203125rem] items-center">
          <Skeleton className="h-3.5 w-28" />
        </div>
        <Skeleton
          className={
            tall
              ? "h-20 touch:h-[5.625rem] w-full rounded-md"
              : "h-ctl-md touch:h-11 w-full rounded-md"
          }
        />
        {hint ? <LineSkeleton /> : null}
      </div>
      {action ? (
        <div className="flex justify-end">
          <Skeleton className="h-ctl-sm w-24 rounded-lg" />
        </div>
      ) : null}
    </div>
  );
}

/**
 * The ghost of the legend of a group of fields (`FieldLegend`, a 20 px line): a box of 20 px with a bar of 14 px and
 * the 6 px of air the real legend keeps under it. It stands at the top of a plain block that also holds the group's
 * fields in a `grid gap-4`, so the first field comes 26 px below the top, as under the real legend. The box is
 * `aria-hidden`: the panel that holds it names the wait once.
 */
function GroupLegendSkeleton() {
  return (
    <div
      aria-hidden="true"
      className="mb-1.5 flex h-5 items-center"
      data-slot="group-legend-skeleton"
    >
      <Skeleton className="h-3.5 w-36" />
    </div>
  );
}

/**
 * The ghost of the switch of a preference whose label and help are real text: a track of 36 × 20 px (40 × 24 on a touch
 * screen), the size of the `Switch`, at the top of the row as the switch is. It is `aria-hidden` and has no role: the
 * label that stays on screen is not named twice.
 */
function SwitchSkeleton() {
  return (
    <Skeleton
      aria-hidden="true"
      className="h-5 touch:h-6 touch:w-10 w-9 shrink-0 rounded-full"
    />
  );
}

export {
  ButtonStripSkeleton,
  CategoryRowSkeleton,
  FieldSkeleton,
  GroupLegendSkeleton,
  ImageRowSkeleton,
  LabeledValueSkeleton,
  LegendFiguresSkeleton,
  LineSkeleton,
  MenuRowSkeleton,
  MeterRowSkeleton,
  NameSupportSkeleton,
  NoteLinesSkeleton,
  ProfileRowSkeleton,
  RankingRowSkeleton,
  RowSkeleton,
  SectionHeadSkeleton,
  ShareRowSkeleton,
  Skeleton,
  SwitchSkeleton,
  ThumbnailSkeleton,
  TotalSkeleton,
  TotalValueSkeleton,
};

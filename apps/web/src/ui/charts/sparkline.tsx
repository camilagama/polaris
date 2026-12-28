/* Polaris adaptation of the Bklit UI sparkline (the blocks are in src/ui/bklit/, unchanged but for BKLIT-UI.md), MIT */
import { MotionConfig } from "motion/react";
import { useCallback, useMemo } from "react";
import { useMotionLevel } from "@/lib/motion-level";
import { cn } from "@/lib/utils";
import { AreaSparkline } from "../bklit/charts/sparkline";
import type { ChartColor } from "./chart-data";

export interface SparklineProps {
  className?: string;
  /**
   * The vertical scale: from the lowest to the highest value (`range`, the default: a mean that moves little still has
   * a shape), or from zero (`zero`: a sum, whose drawing must not invent a fall). With a value below zero, `zero` goes
   * from the lowest value to the highest, zero included.
   */
  domain?: "range" | "zero";
  /** The color of the series: a token of the chart palette. The ink (`--chart-line-primary`) when absent. */
  color?: ChartColor;
  /** The height of the drawing in pixels. */
  height?: number;
  /**
   * The point the pointer or the finger reads, or null: with `onRead`, the sparkline reads (crosshair and dot on the
   * point under the pointer) and the caller writes what the point says; the caller also moves it with the keyboard.
   */
  onRead?: (index: number | null) => void;
  /** The point read now (the caller's state), with `onRead`. */
  readIndex?: number | null;
  /** Drawn finished, with no entrance and with the reading jumping (a phone, v7 § 7, and reduced motion). */
  still?: boolean;
  /** The values in order, one per day. Nothing is drawn without any. */
  values: readonly number[];
  /** A fixed width in pixels, for a test or a static page; measured from the box when absent. */
  width?: number;
}

/**
 * The miniature of a series inside a card with a number: Bklit UI's `AreaSparkline` (its entrance, a fill that fades to
 * nothing, a dot on the last value), with no axis, no grid and no focus. It is `aria-hidden`: the number beside it is
 * the information, and a screen reader hears that, not a drawing it cannot read. With `onRead` the pointer and the
 * finger read a point (the recipe "KPI sparklines"): the card writes the point read; its keyboard control is the
 * card's. Below the `full` level of motion (a phone,
 * `prefers-reduced-motion`), and with `still`, the entrance, the morph and the spring are off: it is drawn finished.
 * With a value below zero there is no fill. A value that is not a finite number is drawn as zero.
 */
export function Sparkline({
  className,
  color,
  domain = "range",
  height = 32,
  onRead,
  readIndex,
  still: drawnFinished = false,
  values,
  width,
}: SparklineProps) {
  const still = useMotionLevel() !== "full" || drawnFinished;
  // the data follow the content of the values, not the identity of the array a screen builds on each render
  const signature = values.join();
  const data = useMemo(
    () =>
      values.map((value) => ({ value: Number.isFinite(value) ? value : 0 })),
    [signature]
  );
  const read = useCallback((index: number | null) => onRead?.(index), [onRead]);
  if (values.length === 0) {
    return null;
  }
  // a series whose values are all equal (one point, or all zero) is a straight line: the fill under it would be a block that says nothing
  const flat = values.every((value) => value === values[0]);
  const lowest = Math.min(0, ...data.map((point) => point.value));
  const loss = lowest < 0;
  // the Bklit block takes a single bound as the floor and reads the top from the data, which may be all below zero
  const zeroScale: [number, number?] = loss
    ? [lowest, Math.max(0, ...data.map((point) => point.value))]
    : [0];
  return (
    <span
      aria-hidden="true"
      className={cn("block w-full", className)}
      style={{ height }}
    >
      <MotionConfig reducedMotion={still ? "always" : "user"}>
        <AreaSparkline
          animate={!still}
          {...(still ? { dataTransitionDuration: 0 } : {})}
          {...(color ? { color } : {})}
          data={data}
          dataKey="value"
          endDot
          // below zero the block fills from zero, or from the top of the box, down to the line: it would read as a gain
          {...(flat || loss ? { fillOpacity: 0 } : {})}
          height={height}
          hoverTransition={!still}
          interactive={onRead !== undefined}
          {...(onRead
            ? { hoverIndex: readIndex ?? null, onHoverChange: read }
            : {})}
          {...(domain === "zero" ? { yDomain: zeroScale } : {})}
          width={width}
        />
      </MotionConfig>
    </span>
  );
}

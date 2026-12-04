import { useLayoutEffect, useRef } from "react";
import { cn } from "@/lib/utils";

/**
 * The cell of a block, which keeps while `keep` the height it had the last time it was measured with figures
 * (`measure`). It is the cell itself that holds the height (`KeptHeight` would add a box between the cell and the
 * block, one that does not shrink below its content like the cell does).
 */
function LowerCell({
  children,
  keep,
  measure,
}: {
  children: React.ReactNode;
  keep: boolean;
  measure: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const last = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (measure && !keep && box.current) {
      last.current = box.current.offsetHeight;
    }
  });
  const height = keep ? last.current : null;
  return (
    <div
      className="grid min-w-0"
      ref={box}
      style={height ? { minHeight: height } : undefined}
    >
      {children}
    </div>
  );
}

/**
 * One row of the lower blocks: the cards of a pair stand side by side from 960 px of content and stretch to one height.
 * The chart and the ranking keep, without a connection and without a copy, the height they had with figures, so the
 * blocks under them stay where they were when the connection goes and when it comes back.
 */
function LowerRow({
  children,
  className,
  keep,
  measure,
  pair,
}: {
  children: (readonly [string, React.ReactNode])[];
  className: string;
  keep: boolean;
  measure: boolean;
  pair: boolean;
}) {
  return (
    <div
      className={cn("group/row grid min-w-0 gap-4", className)}
      {...(pair ? { "data-pair": "" } : {})}
    >
      {children.map(([key, node]) => (
        <LowerCell keep={keep} key={key} measure={measure}>
          {node}
        </LowerCell>
      ))}
    </div>
  );
}

const present = (cells: (readonly [string, React.ReactNode])[]) =>
  cells.filter(([, node]) => node !== null && node !== undefined);

/**
 * The blocks under the KPI cards, in pairs by the width of the content area (the container, not the window: the side
 * menu opened or closed moves it by about 230 px). The DOM is the reading order on every width: Vendas por dia, Mais
 * vendidos, Meta, Ritmo de vendas. From 960 px a row is a pair of one height: the chart (3/5) and the ranking (2/5);
 * then the goal (2/5) and the map (3/5), the proportion of the row above mirrored, with the map's cell growing with its
 * card; a store with no goal has there a card with the way to set one, as tall as the map. A goal left alone in its row
 * (the map was not read) keeps its 2/5 column, the other one empty, so it is not drawn 1000 px wide. Below 960 px every block takes a row (the goal with none is a thin strip).
 */
export function LowerBlocks({
  chart,
  goal,
  keep,
  measure,
  ranking,
  rhythm,
}: {
  chart: React.ReactNode;
  goal: React.ReactNode;
  /** No connection and no copy: the chart and the ranking keep the height they had with figures. */
  keep: boolean;
  /** The chart and the ranking with figures are on the screen: their height is the one to keep. */
  measure: boolean;
  ranking: React.ReactNode;
  rhythm: React.ReactNode;
}) {
  const upper = present([
    ["chart", chart],
    ["ranking", ranking],
  ]);
  const lower = present([
    ["goal", goal],
    ["rhythm", rhythm],
  ]);
  return (
    <div className="@container/home min-w-0" data-home-lower="">
      <div className="grid min-w-0 gap-4">
        {upper.length > 0 ? (
          <LowerRow
            className={
              upper.length === 2
                ? "@min-[60rem]/home:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]"
                : ""
            }
            keep={keep}
            measure={measure}
            pair={upper.length === 2}
          >
            {upper}
          </LowerRow>
        ) : null}
        {lower.length > 0 ? (
          <LowerRow
            className={
              lower.length === 2 || lower[0]?.[0] === "goal"
                ? "@min-[60rem]/home:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]"
                : ""
            }
            keep={false}
            measure={false}
            pair={lower.length === 2}
          >
            {lower}
          </LowerRow>
        ) : null}
      </div>
    </div>
  );
}

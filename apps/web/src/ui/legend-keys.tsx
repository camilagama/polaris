/** A sample of a line in the legend: its color and, for the second series, its dash. */
export function LegendKey({
  color,
  dash,
}: {
  color: string;
  dash?: string | undefined;
}) {
  return (
    <svg aria-hidden="true" height={8} width={16}>
      <line
        stroke={color}
        strokeDasharray={dash}
        strokeLinecap="round"
        strokeWidth={2}
        x1={1}
        x2={15}
        y1={4}
        y2={4}
      />
    </svg>
  );
}

/** A sample of the hatch of an unknown day: the same lines at 45° as the plot. */
export function HatchKey({ strokeWidth = 1.6 }: { strokeWidth?: number }) {
  return (
    <svg aria-hidden="true" height={10} width={10}>
      <rect
        fill="var(--chart-unknown)"
        fillOpacity={0.08}
        height={10}
        width={10}
      />
      {[2, 6, 10, 14].map((offset) => (
        <line
          key={offset}
          stroke="var(--chart-unknown)"
          strokeWidth={strokeWidth}
          x1={offset - 10}
          x2={offset}
          y1={10}
          y2={0}
        />
      ))}
    </svg>
  );
}

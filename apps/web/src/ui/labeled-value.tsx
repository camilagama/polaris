import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** The pair "13 px label over the value"; it goes inside a `<dl>`. */
interface LabeledValueProps {
  children: ReactNode;
  className?: string | undefined;
  label: string;
}

export function LabeledValue({
  children,
  className,
  label,
}: LabeledValueProps) {
  return (
    <div className={cn("grid min-w-0 content-start gap-0.5", className)}>
      <dt className="text-muted-foreground text-support">{label}</dt>
      <dd className="[overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}

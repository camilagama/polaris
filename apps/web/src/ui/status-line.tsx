import type { ReactNode } from "react";

/** What the screen is doing or just did, without asking the person anything: one muted `role="status"` paragraph. No `className` and no tone on purpose, so the paragraph is not written by hand again; the words are the screen's. */
export function StatusLine({
  children,
  id,
}: {
  children: ReactNode;
  id?: string;
}) {
  return (
    <p
      className="text-pretty text-muted-foreground [overflow-wrap:anywhere]"
      id={id}
      role="status"
    >
      {children}
    </p>
  );
}

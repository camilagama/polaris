import type { ReactNode } from "react";
import { Card } from "./card";
import { StatusLine } from "./status-line";

/** The few words of a list that has nothing to show, and what to do next: the body both `ListNotice` and the `ListBlock` draw. */
export function ListNoticeBody({ children }: { children: ReactNode }) {
  return (
    <div className="grid justify-items-center gap-3 text-pretty px-4 text-center">
      {children}
    </div>
  );
}

/** Loading, empty or no result of a list: a card with a few words, and what to do next when there is one. */
export function ListNotice({ children }: { children: ReactNode }) {
  return (
    <Card className="py-6">
      <ListNoticeBody>{children}</ListNoticeBody>
    </Card>
  );
}

/** The sentence a list says when the search found nothing: a `StatusLine`, which keeps the status role and the muted tone in one place; the words are the screen's. */
export function ListNoResult({ children }: { children: ReactNode }) {
  return <StatusLine>{children}</StatusLine>;
}

/**
 * The centred, padded sentence of a search that found nothing, for what is not the empty state of a `ListBlock`:
 * `ListNoResult` inside the body a list notice draws, with the way out of the search under it when there is one.
 */
export function NoResultNotice({
  action,
  children,
}: {
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <ListNoticeBody>
      <ListNoResult>{children}</ListNoResult>
      {action}
    </ListNoticeBody>
  );
}

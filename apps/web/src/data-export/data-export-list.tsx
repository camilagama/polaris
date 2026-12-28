import { type MouseEvent, type RefObject, useCallback, useRef } from "react";
import { LIST_REFRESHING_TEXT } from "@/lib/list-refresh-text";
import { Block, BlockHeader, BlockPanel } from "@/ui/block";
import { Button } from "@/ui/button";
import { LinkButton } from "@/ui/link-button";
import { ResultAlert } from "@/ui/result-notice";
import { LineSkeleton } from "@/ui/skeleton";
import { SUPPORT_CLASS } from "@/ui/title-class";
import { connectionControlProps } from "../app-shell/connection-required-notice";
import { useFocusTitleWhenGone } from "../lib/use-focus-title-when-gone";
import {
  type DataExportItem,
  type ExportView,
  exportView,
  NO_EXPORTS_TEXT,
} from "./data-export-model";

export interface DataExportListProps {
  /** Null until the first read answered. */
  exports: readonly DataExportItem[] | null;
  /** Grows with each failed read: the alert is said again even when the sentence is the same. */
  failedReads?: number;
  /** The address of a file: the store's route, or the closed store's (`/api/closed-exports/...`). */
  fileHref: (exportId: string, ordinal: number) => string;
  /** A failed read, already as text. */
  loadError: string | null;
  /** The instant "pronta" and "expirada" are judged at. */
  now: number;
  online: boolean;
  /** Reads the list again: the only way the list is read again besides opening the screen (no read timer, no read on focus); the clock that expires a copy does not read it. */
  onRefresh: () => void;
  refreshing: boolean;
  /** The store's time zone, for the dates. */
  timeZone: string;
}

const TITLE_ID = "data-export-list-title";

function stopOffline(event: MouseEvent<HTMLAnchorElement>) {
  event.preventDefault();
}

function ExportEntry({
  fileHref,
  online,
  title,
  view,
}: {
  fileHref: DataExportListProps["fileHref"];
  online: boolean;
  title: RefObject<HTMLHeadingElement | null>;
  view: ExportView;
}) {
  const download = useFocusTitleWhenGone(view.files.length > 0, title);
  return (
    <li
      className="grid min-w-0 gap-2 border-border border-t py-3 [overflow-wrap:anywhere] first:border-t-0 first:pt-0 last:pb-0"
      data-export-state={view.kind}
    >
      <div className="grid gap-0.5">
        <p className="font-medium">{view.requested}</p>
        <p className={SUPPORT_CLASS}>{view.formats}</p>
      </div>
      <p>{view.text}</p>
      {view.files.length > 0 ? (
        <ul className="flex flex-wrap gap-3">
          {view.files.map((file) => (
            <li className="min-w-0 max-w-full" key={file.ordinal}>
              <LinkButton
                className="h-auto min-h-ctl-md max-w-full whitespace-normal py-1.5 text-left [overflow-wrap:anywhere]"
                href={fileHref(view.id, file.ordinal)}
                onBlur={download.onBlur}
                onClick={online ? undefined : stopOffline}
                onFocus={download.onFocus}
                variant="outline"
                {...connectionControlProps(online)}
              >
                {file.label}
              </LinkButton>
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

/**
 * "Suas cópias": the copies the server lists, each with what is true of it now, and a link per file to the route that
 * streams it (the screen never reads a file into the tab). Used by Configurações and, with the closed store's route,
 * by the panel of a closed store. While it is read again the button is `aria-disabled`, not `disabled` (a focused
 * button that becomes `disabled` loses the focus to the body), and the wait is said once, in a status.
 */
export function DataExportList({
  exports,
  failedReads,
  fileHref,
  loadError,
  now,
  onRefresh,
  online,
  refreshing,
  timeZone,
}: DataExportListProps) {
  const title = useRef<HTMLHeadingElement>(null);
  const handleRefresh = useCallback(() => {
    if (online && !refreshing) {
      onRefresh();
    }
  }, [online, onRefresh, refreshing]);
  return (
    <Block aria-labelledby={TITLE_ID}>
      <BlockHeader
        action={
          <Button
            aria-busy={refreshing}
            onClick={handleRefresh}
            size="sm"
            variant="outline"
            {...connectionControlProps(online)}
            {...(refreshing ? { "aria-disabled": true as const } : {})}
          >
            Atualizar lista
          </Button>
        }
        id={TITLE_ID}
        level={3}
        title="Suas cópias"
        titleRef={title}
      />
      <BlockPanel className="gap-3">
        {loadError ? (
          <ResultAlert key={failedReads} tone="error">
            {loadError}
          </ResultAlert>
        ) : null}
        {/* the list is being read: the line of the empty list keeps its place, the case of a store with no copy */}
        {exports === null && !loadError ? (
          <div role="status">
            <span className="sr-only">Carregando suas cópias…</span>
            <LineSkeleton />
          </div>
        ) : null}
        {/* a region born with its text may not be said: after a failed first read it waits in the page, empty and with no
        role, and is a status while the list is read again */}
        {exports === null && !loadError ? null : (
          <p
            aria-live="polite"
            className="sr-only"
            role={exports !== null || refreshing ? "status" : undefined}
          >
            {refreshing ? LIST_REFRESHING_TEXT : ""}
          </p>
        )}
        {exports !== null && exports.length === 0 ? (
          <p className={SUPPORT_CLASS}>{NO_EXPORTS_TEXT}</p>
        ) : null}
        {exports !== null && exports.length > 0 ? (
          <ul className="grid min-w-0">
            {exports.map((item) => (
              <ExportEntry
                fileHref={fileHref}
                key={item.id}
                online={online}
                title={title}
                view={exportView(item, now, timeZone)}
              />
            ))}
          </ul>
        ) : null}
      </BlockPanel>
    </Block>
  );
}

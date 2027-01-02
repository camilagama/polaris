import type { SaleDetailReadModel } from "@polaris/contracts";
import {
  type ComponentProps,
  Fragment,
  type ReactNode,
  type Ref,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

import { withoutRetryAsk } from "@/lib/retry-notice";
import { cn } from "@/lib/utils";
import { Block, BlockHeader, BlockPanel } from "@/ui/block";
import { HelpTip } from "@/ui/help-tip";
import { InsetBlock } from "@/ui/inset-block";
import { LabeledValue } from "@/ui/labeled-value";
import { LoadingBlock } from "@/ui/loading-block";
import { ReadErrorNotice } from "@/ui/read-error-notice";
import { RetryButton } from "@/ui/retry-button";
import { StatusLine } from "@/ui/status-line";
import { NAME_CLASS, SUPPORT_CLASS } from "@/ui/title-class";
import {
  ScreenTitle,
  type TitleBack,
  TitleLine,
} from "../app-shell/screen-title";
import { invalidatePreviousWindow } from "../home/previous-window-copy";
import { useConnectionReturn } from "../lib/browser-connection";
import { focusLater } from "../lib/focus";
import { useCurrentOrganization } from "../lib/current-organization";
import { browserStorage } from "../lib/current-organization-model";
import { orpcClient } from "../lib/orpc";
import { isPlainClick } from "../lib/plain-click";
import { readWithRetry } from "../lib/read-with-retry";
import { useFocusTitleWhenGone } from "../lib/use-focus-title-when-gone";
import { armHistoryReturn } from "./history-return";
import {
  type SaleAction,
  SaleActionsMenu,
  type SaleActionsOffer,
} from "./sale-actions-menu";
import { sessionStorageOrNull } from "./sale-attempt-storage";
import { ItemName } from "./confirmed-sale-parts";
import { CurrentCustomerSummary } from "./customer-summary";
import { SaleCancelPanel } from "./sale-cancel-panel";
import {
  noticeAfterUnreadRead,
  type SaleChange,
  type SaleNotice,
} from "./sale-cancellation-model";
import {
  isLatestRequest,
  nextRequestToken,
  type RequestSequence,
  readSaleIdParam,
} from "./sale-customer-link-model";
import {
  CustomerDialogs,
  CustomerHistory,
  CustomerSaveError,
  type SaleCustomerLink,
  useSaleCustomerLink,
} from "./sale-customer-panel";
import type { Loadable } from "./sale-form-model";
import { SaleStatusBadges } from "./sale-history-list";
import {
  cancelOffer,
  detailLoadErrorMessage,
  type SaleDetailView,
  saleDetailView,
  saleTimelineEvents,
} from "./sale-history-model";
import { SaleIdMissing } from "./sale-id-missing";
import { SaleNoticeRegion } from "./sale-notice-region";
import { SaleReceipt } from "./sale-receipt";
import { SaleReturnPanel } from "./sale-return-panel";
import { SaleTimeline } from "./sale-timeline";

type DialogFinalFocus = ComponentProps<typeof SaleReturnPanel>["finalFocus"];

/** The root of a piece of the screen, as the other screens write it. */
const UI_ROOT = "grid gap-4";

/** The receipt is 42 rem wide (`SaleReceipt`) until the second column enters at 1280 px, so the line's action ends on the receipt's frame. */
const RECEIPT_TITLE_LINE = "max-w-2xl xl:max-w-none";

function historyBack(saleId: string | null): TitleBack {
  return {
    href: "/sales/history",
    label: "Voltar para o histórico",
    onClick: (event) => {
      if (isPlainClick(event) && saleId !== null) {
        armHistoryReturn(sessionStorageOrNull(), saleId);
      }
    },
  };
}

function StateCard({ children }: { children: ReactNode }) {
  return (
    <Block className="items-center text-center" variant="plain">
      <StatusLine>{children}</StatusLine>
    </Block>
  );
}

interface DetailContentProps {
  back: TitleBack;
  organizationId: string;
  saleId: string;
}

/** The title of the screen, and its one `h1`; `titleRef` is where the focus goes when the retry button leaves. */
function DetailTitle({ titleRef }: { titleRef?: Ref<HTMLHeadingElement> }) {
  return (
    <ScreenTitle
      help={
        <HelpTip about="Detalhe da venda">
          A venda confirmada é um registro que não muda. Cancelamento e cliente
          são registros à parte.
        </HelpTip>
      }
      ref={titleRef}
      tabIndex={-1}
    >
      Detalhe da venda
    </ScreenTitle>
  );
}

/** The line of the receipt that names the customer of the sale, with the way to read it again when that failed. */
function CustomerLine({ link }: { link: SaleCustomerLink }) {
  const { currentView } = link;
  const retry =
    currentView.kind === "error" ? link.handleRetry : link.retryName;
  const failed =
    currentView.kind === "error" || currentView.kind === "customer-error";
  return (
    <div className="grid gap-3" data-sale-customer="">
      <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 [overflow-wrap:anywhere]">
        <span className="text-muted-foreground">Cliente:</span>
        <span
          className={
            failed
              ? "focus-ring rounded-sm text-destructive"
              : "focus-ring rounded-sm font-medium"
          }
          data-sale-customer-name=""
          ref={link.nameLine}
          role="status"
          tabIndex={-1}
        >
          {failed ? withoutRetryAsk(currentView.label) : currentView.label}
        </span>
      </p>
      {failed ? (
        <RetryButton
          className="justify-self-start"
          onBlur={link.linkRetryFocus.onBlur}
          onClick={retry}
          onFocus={link.linkRetryFocus.onFocus}
        />
      ) : null}
      <CurrentCustomerSummary
        customerId={link.linkedCustomerId}
        load={link.state.currentCustomer}
      />
    </div>
  );
}

function offerOf(
  detail: SaleDetailReadModel | null,
  refreshing: boolean,
  link: SaleCustomerLink
): SaleActionsOffer {
  if (detail === null) {
    return {
      cancel: false,
      cancelBlockedReason: null,
      choose: null,
      linking: false,
      remove: false,
      return: false,
    };
  }
  const view = saleDetailView(detail);
  return {
    cancel: cancelOffer(view, refreshing) === "panel",
    cancelBlockedReason: view.cancelBlockedReason,
    choose: link.chooseAction?.action ?? null,
    linking: link.status.kind === "submitting",
    remove: link.removeAction !== undefined,
    return: view.canReturn,
  };
}

function SaleDetailContent({
  back,
  organizationId,
  saleId,
}: DetailContentProps) {
  const [load, setLoad] = useState<Loadable<SaleDetailReadModel>>({
    status: "loading",
  });
  const [notice, setNotice] = useState<SaleNotice | null>(null);
  // the sale changed and the detail is being read again: what the page offers is still the old state
  const [refreshing, setRefreshing] = useState(false);
  const [dialog, setDialog] = useState<OpenDialog | null>(null);
  const sequence = useRef<RequestSequence>({ current: 0 });
  // the store's date of the sale, from the last read: a return or a cancellation of a sale from before the open month
  // changes the days the Início keeps ("janela anterior")
  const occurredOn = useRef<string | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const noticeRef = useRef<HTMLDivElement>(null);
  // where the focus goes when a dialog closes: the button that opened the menu, or the notice of a result
  const afterClose = useRef<"notice" | "trigger">("trigger");
  const retryFocus = useFocusTitleWhenGone<HTMLHeadingElement>(
    load.status === "error"
  );

  const announce = useCallback((next: SaleNotice) => {
    afterClose.current = "notice";
    setNotice(next);
  }, []);
  const link = useSaleCustomerLink({
    onSaved: useCallback(
      (message: string) => announce({ message, ok: true }),
      [announce]
    ),
    organizationId,
    saleId,
  });

  const detail = load.status === "ready" ? load.value : null;
  const open = openDialogs(dialog, detail);
  // a dialog whose panel is gone (the sale changed under it) is not left "open" for the next one with the same key
  const stale = dialog !== null && !open.cancel && !open.return;
  useEffect(() => {
    if (stale) {
      setDialog(null);
      // after the dialog that went away has given the focus back to what opened it
      focusLater(() => noticeRef.current?.focus());
    }
  }, [stale]);
  // a result goes to the notice at once, unless a dialog is still open over it (a failure that keeps its dialog)
  const anyDialogOpen =
    open.cancel || open.return || link.choosing || link.removing;
  const dialogOpen = useRef<boolean>(anyDialogOpen);
  useEffect(() => {
    dialogOpen.current = anyDialogOpen;
  }, [anyDialogOpen]);
  useEffect(() => {
    if (notice !== null && !dialogOpen.current) {
      noticeRef.current?.focus();
    }
  }, [notice]);

  // the summary of the customer counts the sale as it was read: when the sale changes under the page (cancelled or
  // returned here, or from another device), it is read again, which the customer link alone would not do
  const refreshLink = useRef(link.handleRefresh);
  refreshLink.current = link.handleRefresh;
  const saleView = detail === null ? null : saleDetailView(detail);
  const saleState =
    saleView === null
      ? null
      : `${saleView.cancellation === null ? "confirmed" : "cancelled"}:${saleView.returnPanelKey}`;
  const readSaleState = useRef<string | null>(null);
  useEffect(() => {
    if (saleState === null) {
      return;
    }
    if (readSaleState.current !== null && readSaleState.current !== saleState) {
      refreshLink.current();
    }
    readSaleState.current = saleState;
  }, [saleState]);

  /** False only when the read that is still wanted failed; one a newer read took the place of is not a failure. */
  const loadDetail = useCallback(async (): Promise<boolean> => {
    const token = nextRequestToken(sequence.current);
    setLoad((current) =>
      current.status === "ready" ? current : { status: "loading" }
    );
    try {
      const value = await readWithRetry(
        (signal) => orpcClient.sale.get({ organizationId, saleId }, { signal }),
        { isCurrent: () => isLatestRequest(sequence.current, token) }
      );
      if (isLatestRequest(sequence.current, token)) {
        occurredOn.current = value.sale.sale.occurredOn;
        setLoad({ status: "ready", value });
      }
      return true;
    } catch (error) {
      if (isLatestRequest(sequence.current, token)) {
        setLoad({ message: detailLoadErrorMessage(error), status: "error" });
        return false;
      }
      return true;
    }
  }, [organizationId, saleId]);

  useEffect(() => {
    loadDetail().catch(() => undefined);
    return () => {
      nextRequestToken(sequence.current);
    };
  }, [loadDetail]);

  const handleRetry = useCallback(() => {
    loadDetail().catch(() => undefined);
  }, [loadDetail]);
  const online = useConnectionReturn(() => {
    if (load.status === "error") {
      handleRetry();
      // the customer of the sale has a read of its own, cut by the same drop
      link.handleRefresh();
    }
  });
  const handleSaleChanged = useCallback(
    ({ unreadMessage, ...change }: SaleChange) => {
      // also after a failure that asks to reload: the server may have taken the attempt, and a copy that may be old is
      // worse than one more read
      invalidatePreviousWindow(
        browserStorage(),
        organizationId,
        occurredOn.current
      );
      announce(change);
      // only after a success, whose dialog is done: a failure keeps the dialog open, with its locked attempt
      setRefreshing(change.ok);
      loadDetail()
        .catch(() => true)
        .then((read) => {
          setRefreshing(false);
          if (!read && unreadMessage !== undefined) {
            // the notice says the data was reloaded; it only gives way if no other notice took its place meanwhile
            setNotice((current) =>
              noticeAfterUnreadRead(current, change, unreadMessage)
            );
          }
        });
    },
    [announce, loadDetail, organizationId]
  );
  const handleAction = useCallback(
    (action: SaleAction) => {
      afterClose.current = "trigger";
      if (action === "choose") {
        link.openChoice();
      } else if (action === "remove") {
        link.askRemove();
      } else {
        setDialog({
          action,
          panelKey:
            detail === null ? "" : saleDetailView(detail).returnPanelKey,
        });
      }
    },
    [detail, link.askRemove, link.openChoice]
  );
  const handleDialogClose = useCallback(() => setDialog(null), []);
  const finalFocus = useCallback(
    () =>
      afterClose.current === "notice" && noticeRef.current
        ? noticeRef.current
        : triggerRef.current,
    []
  );

  return (
    <div className={UI_ROOT}>
      <header>
        <TitleLine
          action={
            <SaleActionsMenu
              offer={offerOf(detail, refreshing, link)}
              onAction={handleAction}
              online={online}
              triggerRef={triggerRef}
            />
          }
          actionBeside
          back={back}
          className={RECEIPT_TITLE_LINE}
        >
          <DetailTitle titleRef={retryFocus.title} />
        </TitleLine>
      </header>
      <SaleNoticeRegion notice={notice} noticeRef={noticeRef} />
      <CustomerSaveError link={link} />
      {link.status.kind === "submitting" ? (
        <StatusLine>{link.status.message}</StatusLine>
      ) : null}
      {load.status === "loading" ? (
        <LoadingBlock label="Carregando venda…" />
      ) : null}
      {load.status === "error" ? (
        <ReadErrorNotice
          message={load.message}
          onBlur={retryFocus.onBlur}
          onFocus={retryFocus.onFocus}
          onRetry={handleRetry}
        />
      ) : null}
      {detail ? (
        <>
          <ReadyDetailTop
            customer={<CustomerLine link={link} />}
            detail={detail}
            refreshing={refreshing}
          />
          <CustomerHistory framed link={link} />
          <ReadyDetailDialogs
            detail={detail}
            open={open}
            finalFocus={finalFocus}
            onClose={handleDialogClose}
            onSaleChanged={handleSaleChanged}
            organizationId={organizationId}
            saleId={saleId}
          />
        </>
      ) : null}
      <CustomerDialogs finalFocus={finalFocus} link={link} />
    </div>
  );
}

const AFTER_COMMA = /(?<=,) /;
const OPENS_WITH_NUMBER = /^\d/;

/**
 * The quantities of a returned line. A count that opens with a number is a box, so it goes whole to the next line and
 * the number never parts from its word; "nenhuma voltou ao estoque" stays running text.
 */
function ReturnedCounts({ text }: { text: string }) {
  return text
    .split(AFTER_COMMA)
    .map((count) => (
      <Fragment key={count}>
        {" "}
        {OPENS_WITH_NUMBER.test(count) ? (
          <span className="inline-block max-w-full">{count}</span>
        ) : (
          count
        )}
      </Fragment>
    ));
}

/** Returns already made. */
export function ReturnsHistory({ view }: { view: SaleDetailView }) {
  if (view.returnsHistory.length === 0) {
    return null;
  }
  return (
    <Block aria-labelledby="sale-returns-title">
      <BlockHeader id="sale-returns-title" title="Devoluções" />
      <BlockPanel>
        <ul className="grid gap-3">
          {view.returnsHistory.map((entry) => (
            <li
              className="grid gap-1 border-border border-t pt-3 first:border-t-0 first:pt-0"
              key={entry.id}
            >
              <p className="flex items-baseline justify-between gap-3">
                <span className={cn("min-w-0", NAME_CLASS)}>
                  {entry.reasonText}
                </span>
                <span className="sr-only">, </span>
                <span className="shrink-0 text-muted-foreground text-xs">
                  {entry.dateText}
                </span>
              </p>
              {entry.noteText ? (
                <p className={cn(SUPPORT_CLASS, "[overflow-wrap:anywhere]")}>
                  Observação: {entry.noteText}
                </p>
              ) : null}
              <ul className="grid gap-0.5 text-support">
                {entry.lines.map((line) => (
                  <li
                    className="text-pretty [overflow-wrap:anywhere]"
                    key={line.key}
                  >
                    <ItemName end=":" label={line.label} />
                    <ReturnedCounts
                      text={line.text.slice(line.label.length + 2)}
                    />
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      </BlockPanel>
    </Block>
  );
}

interface ReadyDetailTopProps {
  /** The line that names the customer, in the receipt. */
  customer?: ReactNode;
  detail: SaleDetailReadModel;
  refreshing: boolean;
}

/** What the detail shows on the new interface: the receipt, the timeline, the returns made, and the notes about what is offered. */
export function ReadyDetailTop({
  customer,
  detail,
  refreshing,
}: ReadyDetailTopProps) {
  const view = saleDetailView(detail);
  const offer = cancelOffer(view, refreshing);
  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,42rem)_minmax(0,1fr)] xl:items-start">
      <SaleReceipt
        cancelled={view.cancellation !== null}
        customer={customer}
        before={
          view.cancellation ? (
            <InsetBlock
              aria-label="Venda cancelada"
              className="grid gap-2"
              role="note"
            >
              <p className={SUPPORT_CLASS}>
                O registro original abaixo foi preservado, sem edição. Não dá
                para desfazer o&nbsp;cancelamento.
              </p>
              <dl className="grid gap-2 text-pretty sm:grid-cols-2">
                {view.cancellation.rows.map((row) => (
                  <LabeledValue
                    className={cn(row.wide && "sm:col-span-2")}
                    key={row.label}
                    label={row.label}
                  >
                    {row.value}
                  </LabeledValue>
                ))}
              </dl>
            </InsetBlock>
          ) : null
        }
        sale={view.sale}
        status={
          <SaleStatusBadges
            returnsBadge={view.returnsBadge}
            statusLabel={view.statusLabel}
            statusTone={view.statusTone}
          />
        }
      />
      <div className="grid min-w-0 gap-4">
        <SaleTimeline events={saleTimelineEvents(detail)} />
        <ReturnsHistory view={view} />
        {view.allReturnedMessage ? (
          <StateCard>{view.allReturnedMessage}</StateCard>
        ) : null}
        {offer === "waiting" ? (
          <StatusLine>Atualizando a venda…</StatusLine>
        ) : null}
      </div>
    </div>
  );
}

/** The dialog the menu opened, and the quantities it was opened on: a return whose quantities changed closes. */
interface OpenDialog {
  action: "cancel" | "return";
  panelKey: string;
}

/** Which of the two dialogs is open: only while its panel is still there and, for the return, on the same quantities. */
function openDialogs(
  dialog: OpenDialog | null,
  detail: SaleDetailReadModel | null
) {
  const view = detail === null ? null : saleDetailView(detail);
  return {
    cancel: dialog?.action === "cancel" && view?.canCancel === true,
    return:
      dialog?.action === "return" &&
      view?.canReturn === true &&
      dialog.panelKey === view.returnPanelKey,
  };
}

interface ReadyDetailDialogsProps {
  detail: SaleDetailReadModel;
  finalFocus: DialogFinalFocus;
  onClose: () => void;
  onSaleChanged: (change: SaleChange) => void;
  open: ReturnType<typeof openDialogs>;
  organizationId: string;
  saleId: string;
}

/** The forms of the return and of the cancellation, in dialogs that the menu of the title opens. */
function ReadyDetailDialogs({
  detail,
  finalFocus,
  onClose,
  onSaleChanged,
  open,
  organizationId,
  saleId,
}: ReadyDetailDialogsProps) {
  const view = saleDetailView(detail);
  return (
    <>
      {view.canReturn ? (
        <SaleReturnPanel
          finalFocus={finalFocus}
          key={view.returnPanelKey}
          onClose={onClose}
          onSaleChanged={onSaleChanged}
          open={open.return}
          organizationId={organizationId}
          paymentParts={detail.sale.payments?.length ?? 1}
          rows={view.returnRows}
          saleId={saleId}
        />
      ) : null}
      {view.canCancel ? (
        <SaleCancelPanel
          finalFocus={finalFocus}
          key={saleId}
          onClose={onClose}
          onSaleChanged={onSaleChanged}
          open={open.cancel}
          organizationId={organizationId}
          saleId={saleId}
          saleItemCount={detail.sale.items.length}
        />
      ) : null}
    </>
  );
}

/** One sale in full: its receipt, its customer, and the actions that change it, in the menu of the title. */
export function SaleDetailPage() {
  const { organizationId } = useCurrentOrganization();
  const [param] = useState(() => readSaleIdParam(window.location.search));
  const back = historyBack(param.kind === "valid" ? param.saleId : null);
  if (param.kind === "valid") {
    return (
      <div className="grid gap-4">
        <SaleDetailContent
          back={back}
          key={param.saleId}
          organizationId={organizationId}
          saleId={param.saleId}
        />
      </div>
    );
  }
  return (
    <div className="grid gap-4">
      <div className={UI_ROOT}>
        <header>
          <TitleLine back={back}>
            <DetailTitle />
          </TitleLine>
        </header>
        <SaleIdMissing param={param} />
      </div>
    </div>
  );
}

import type {
  InventoryBalanceEntryReadModel,
  InventoryBalanceReadModel,
} from "@polaris/contracts";
import CheckIcon from "lucide-react/dist/esm/icons/check";
import TriangleAlertIcon from "lucide-react/dist/esm/icons/triangle-alert";
import {
  type Dispatch,
  type FormEvent,
  type MouseEvent,
  type RefObject,
  type SetStateAction,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { Alert, AlertDescription } from "@/ui/alert";
import { Button } from "@/ui/button";
import { FieldSet } from "@/ui/field";
import { MoneyText } from "@/ui/hidden-values";
import { InsetBlock } from "@/ui/inset-block";
import { LinkButton } from "@/ui/link-button";
import { navigateInApp } from "../app-shell/address";
import { browserConnection } from "../lib/browser-connection";
import { formatBrlCents } from "../lib/format";
import { focusIsLost, focusLater } from "../lib/focus";
import { orpcClient } from "../lib/orpc";
import { isPlainClick } from "../lib/plain-click";
import { readWithRetry } from "../lib/read-with-retry";
import { useHoldSwap } from "../lib/unsent-work";
import type { LocalWorkspace } from "../offline/runtime/use-local-workspace";
import { queueOfflineStock } from "./queue-offline-stock";
import { PANEL_OPEN_REASON, PANEL_OPEN_REASON_ID } from "./stock-row-actions";
import {
  applyStockFailure,
  backToStockEditing,
  canCloseStock,
  cancelDiscardStock,
  costRefusedOffline,
  discardLockedStock,
  editStockField,
  firstInvalidStockField,
  isStockAwaitingConnection,
  isStockDraftChanged,
  mapStockError,
  markBalanceUnread,
  markListRead,
  prepareStockSubmission,
  receiveNeedsCost,
  requestDiscardStock,
  retargetStock,
  stockCostArrived,
  reviewStock,
  STOCK_ACTION_LABELS,
  STOCK_FIELD_ORDER,
  type StockAction,
  type StockCall,
  type StockCommandState,
  type StockFailure,
  type StockFieldName,
  type StockResult,
  startStockCommand,
  stockAwaitsConnection,
  stockActionBlock,
  stockConfirmRoute,
  stockConnectionReturned,
  stockFieldRefusal,
  stockQueueFailed,
  stockSubmitLabel,
  stockSucceeded,
  validateStockDraft,
  visibleStockIssues,
} from "./stock-command-model";
import {
  Confirmation,
  EditFields,
  FailureNotice,
  LockedNotice,
  stockFieldId,
} from "./stock-panel-fields";
import { type StockTarget, targetBalanceText, unitsText } from "./stock-target";
import { cn } from "@/lib/utils";
import { SUPPORT_CLASS } from "@/ui/title-class";

const newId = () => crypto.randomUUID();

const SALE_PATH = "/sales";

/** No load of the page: without a connection the app on screen stays, with the movement it has just kept. */
function returnToSale(event: MouseEvent<HTMLAnchorElement>) {
  if (isPlainClick(event)) {
    event.preventDefault();
    navigateInApp(SALE_PATH);
  }
}

interface StockCommandPanelProps {
  action: StockAction;
  /** Opened by the link from the sale: the success offers the way back to it. */
  fromSale?: boolean | undefined;
  /** Without a connection: the movement is kept on this device instead of sent. */
  local?: LocalWorkspace | undefined;
  organizationId: string;
  /** The panel was closed; the page restores focus to the row's button. */
  onClose: () => void;
  /** A newer balance for this variant: the server's, or the device's after a movement kept on it. */
  onBalance: (
    balance: InventoryBalanceReadModel,
    updatedAt: string | null
  ) => void;
  /** The variant or its product changed under the screen: reads the list again, and the answer says whether that read worked. */
  onReloadList: () => Promise<boolean> | undefined;
  /** The receive panel is blocked by the unknown cost of the units on hand: open the cost panel in its place. */
  onInformCost?: ((target: StockTarget) => void) | undefined;
  /** Opened above the list (the link from the sale): no row above says the variant or its balance, so the line under the title does. Inside a row the row already says both and the line is left out. */
  standalone?: boolean | undefined;
  /** Whether the panel holds work that would be lost with it: typed, being sent or of unknown outcome. */
  onBusyChange?: ((busy: boolean) => void) | undefined;
  /** The quantity the receive panel opens with (from the link of the sale); 1 when absent. */
  requestedQuantity?: number | undefined;
  target: StockTarget;
  today: string;
  /** The variant as the server gave it, once it answered; only a panel opened without the cost takes its cost. */
  serverEntry?: InventoryBalanceEntryReadModel | undefined;
}

/* -------------------------------------------------------------------------- */
/* Panel                                                                      */
/* -------------------------------------------------------------------------- */

interface ActionsProps {
  /** The id of the notice that says why the action is blocked. */
  blockId: string;
  confirming: boolean;
  label: string;
  locked: boolean;
  onBack: () => void;
  onClose: () => void;
  onConfirm: () => void;
  /** Set while the attempt is locked and the discard was not asked yet: the outline button after the retry. */
  onDiscardRequest: (() => void) | undefined;
  /** The discard button: "Manter movimento" gives the focus back to it. */
  discardRequestRef: RefObject<HTMLButtonElement | null>;
  onReview: () => void;
  /** The button that leads the row: the confirm one, or "Revisar" while the fields are open. */
  primaryRef: RefObject<HTMLButtonElement | null>;
  submitting: boolean;
  blocked: boolean;
  closable: boolean;
}

function Actions({
  blocked,
  blockId,
  closable,
  confirming,
  discardRequestRef,
  label,
  locked,
  onBack,
  onClose,
  onConfirm,
  onDiscardRequest,
  onReview,
  primaryRef,
  submitting,
}: ActionsProps) {
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap gap-3">
        {confirming ? (
          <>
            <Button
              disabled={submitting}
              onClick={onConfirm}
              ref={primaryRef}
              type="button"
            >
              {label}
            </Button>
            {locked ? null : (
              <Button onClick={onBack} type="button" variant="outline">
                Voltar
              </Button>
            )}
          </>
        ) : (
          // aria-disabled, not disabled: the button stays reachable and reads why it is off (the notice above the form)
          <Button
            aria-describedby={blocked ? blockId : undefined}
            aria-disabled={blocked || undefined}
            onClick={blocked ? undefined : onReview}
            ref={primaryRef}
            type="button"
          >
            Revisar
          </Button>
        )}
        {closable ? (
          <Button onClick={onClose} type="button" variant="ghost">
            Fechar
          </Button>
        ) : null}
      </div>
      {onDiscardRequest ? (
        <div>
          <Button
            onClick={onDiscardRequest}
            ref={discardRequestRef}
            type="button"
            variant="ghost"
          >
            Descartar esta tentativa
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/**
 * After the commit that shows the refusal: while the request was in flight the fieldset was off, and a field cannot
 * take focus until it is on again.
 */
function useFocusRefusedField(
  submission: StockCommandState["submission"],
  focus: (field: StockFieldName | null) => void
) {
  const refusedField =
    submission.phase === "failed" ? submission.failure.field : null;
  useEffect(() => {
    if (refusedField !== null) {
      focus(refusedField);
    }
  }, [focus, refusedField]);
}

/**
 * Takes the refusal of a confirmation without a connection off the screen once the connection is back. A focus on the
 * notice goes to `primaryRef`, so it does not drop to the page with it.
 */
function useRetireOfflineRefusal(
  waiting: boolean,
  setState: Dispatch<SetStateAction<StockCommandState>>,
  noticeRef: RefObject<HTMLDivElement | null>,
  primaryRef: RefObject<HTMLButtonElement | null>
) {
  useEffect(() => {
    if (!waiting) {
      return;
    }
    const retire = () => {
      if (browserConnection.isOnline()) {
        if (document.activeElement === noticeRef.current) {
          primaryRef.current?.focus();
        }
        setState(stockConnectionReturned);
      }
    };
    const unsubscribe = browserConnection.subscribe(retire);
    // it may have come back before this effect ran
    retire();
    return unsubscribe;
  }, [waiting, setState, noticeRef, primaryRef]);
}

/**
 * The focus fell with the control that went off (or is on the page itself), or sits where the panel leaves it on its
 * own: no control of the person's choosing has it.
 */
function focusIsLostOrResting(...resting: Array<HTMLElement | null>): boolean {
  const active = document.activeElement;
  return (
    focusIsLost() || (active instanceof HTMLElement && resting.includes(active))
  );
}

/** Takes the focus to the panel, unless the person is in the search or elsewhere. */
function focusPanelFromInside(panel: HTMLElement | null): void {
  if (focusIsLost() || panel?.contains(document.activeElement)) {
    panel?.focus();
  }
}

/** Why the buttons of the list are off while this panel is open: they point at it with `aria-describedby`. */
function PanelOpenReason() {
  return (
    <p className={cn(SUPPORT_CLASS, "text-pretty")} id={PANEL_OPEN_REASON_ID}>
      {PANEL_OPEN_REASON}
    </p>
  );
}

function StockBalanceLine({ balance }: { balance: InventoryBalanceReadModel }) {
  return (
    <p className={SUPPORT_CLASS}>
      Saldo: {unitsText(balance.quantity)} ·{" "}
      {balance.movingAverageCost === null ? (
        "custo médio desconhecido"
      ) : (
        <>
          custo médio:{" "}
          <MoneyText inline text={formatBrlCents(balance.movingAverageCost)} />
        </>
      )}
    </p>
  );
}

interface SuccessViewProps {
  fromSale: boolean;
  onClose: () => void;
  prefix: string;
  statusRef: RefObject<HTMLDivElement | null>;
  submission: Extract<StockCommandState["submission"], { phase: "success" }>;
  title: string;
}

function SuccessView({
  fromSale,
  onClose,
  prefix,
  statusRef,
  submission,
  title,
}: SuccessViewProps) {
  return (
    <InsetBlock
      aria-labelledby={`${prefix}-title`}
      className="grid gap-3"
      role="region"
    >
      <div
        className="focus-ring grid gap-1 rounded-sm"
        ref={statusRef}
        role="status"
        tabIndex={-1}
      >
        <h3
          className="flex items-center gap-2 text-section"
          id={`${prefix}-title`}
        >
          <CheckIcon aria-hidden="true" className="size-4 shrink-0" />
          {title}
        </h3>
        <p>
          <MoneyText inline text={submission.message} />
        </p>
        {submission.queued ? null : (
          <StockBalanceLine balance={submission.balance} />
        )}
      </div>
      <PanelOpenReason />
      <div className="flex flex-wrap gap-3">
        {fromSale ? (
          <LinkButton href={SALE_PATH} onClick={returnToSale}>
            Voltar para a venda
          </LinkButton>
        ) : null}
        <Button
          onClick={onClose}
          type="button"
          variant={fromSale ? "ghost" : "default"}
        >
          Fechar
        </Button>
      </div>
    </InsetBlock>
  );
}

/**
 * One stock command on one variant, in two steps: fill in and review, then
 * confirm. An unknown outcome locks the attempt and a retry resends the same
 * command ID, so the server never records the movement twice.
 */
export function StockCommandPanel({
  action,
  fromSale = false,
  local,
  onBalance,
  onBusyChange,
  onClose,
  onInformCost,
  onReloadList,
  organizationId,
  requestedQuantity,
  serverEntry,
  standalone = false,
  target,
  today,
}: StockCommandPanelProps) {
  const [state, setState] = useState(() =>
    startStockCommand(action, target, today, requestedQuantity)
  );
  // adjusted while rendering, so no frame is drawn with the server's row and the panel without its cost
  const arrived = stockCostArrived(state, serverEntry);
  if (arrived !== state) {
    setState(arrived);
  }
  useHoldSwap(isStockDraftChanged(state));
  const busy = isStockDraftChanged(state) || !canCloseStock(state);
  useEffect(() => {
    onBusyChange?.(busy);
  }, [busy, onBusyChange]);
  const inFlight = useRef<boolean>(false);
  const mounted = useRef<boolean>(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const statusRef: RefObject<HTMLDivElement | null> = useRef(null);
  const panelRef: RefObject<HTMLDivElement | null> = useRef(null);
  const summaryRef: RefObject<HTMLElement | null> = useRef(null);
  const noticeRef: RefObject<HTMLDivElement | null> = useRef(null);
  const discardRequestRef: RefObject<HTMLButtonElement | null> = useRef(null);
  const primaryRef: RefObject<HTMLButtonElement | null> = useRef(null);
  const prefix = `stock-${target.variantId}-${action}`;
  const focus = useCallback(
    (field: StockFieldName | null) => {
      if (field === null) {
        return;
      }
      const element = document.getElementById(stockFieldId(prefix, field));
      element?.focus();
      // a quantity that opens filled is replaced by typing, not appended to
      if (
        element instanceof HTMLInputElement &&
        element.inputMode === "numeric"
      ) {
        element.select();
      }
    },
    [prefix]
  );
  const labels = STOCK_ACTION_LABELS[action];

  /** The first field, or the panel itself when the action is blocked and no field can take focus. */
  const focusEntry = useCallback(
    (at: StockAction, on: StockTarget) => {
      if (stockActionBlock(at, on) === null) {
        focus(STOCK_FIELD_ORDER[at][0] ?? null);
      } else {
        panelRef.current?.focus();
      }
    },
    [focus]
  );
  useEffect(() => {
    // Opening the panel moves focus into it
    focusEntry(action, target);
  }, [action, focusEntry, target]);
  // Counts the answers of the command that ask for the notice to take the focus. A state, not a timer: the answer
  // arrives outside an event, so the commit that draws the notice can come after any timer.
  const [noticeAsked, setNoticeAsked] = useState(0);
  const focusNotice = useCallback(
    () => setNoticeAsked((count) => count + 1),
    []
  );
  // the same sentence on a second refusal changes nothing in the page, so a new key makes the alert be said again
  const [offlineRefusals, setOfflineRefusals] = useState(0);

  /** Nothing is sent. `wait` leaves the focus on the button and `refuse` takes it to the notice; both notices go by themselves when the connection is back. */
  const refuseWithoutConnection = useCallback(
    (current: StockCommandState, route: "refuse" | "wait") => {
      // the new notice replaces the one on screen, so a focus on it would drop to the page
      if (route === "refuse" || document.activeElement === noticeRef.current) {
        focusNotice();
      }
      setState(
        route === "wait"
          ? stockAwaitsConnection(current)
          : costRefusedOffline(current)
      );
      setOfflineRefusals((count) => count + 1);
    },
    [focusNotice]
  );
  useEffect(() => {
    // The confirm button is off while the command runs, which drops the focus on the page: a refusal without a field or
    // a doubt takes it here, unless the person went to another control. The later read that completes the sentence
    // does not ask, so it does not move the focus.
    const notice = noticeRef.current;
    if (
      noticeAsked > 0 &&
      notice &&
      focusIsLostOrResting(panelRef.current, summaryRef.current)
    ) {
      notice.focus();
    }
  }, [noticeAsked]);

  const reviewing = state.step === "confirming";
  useEffect(() => {
    // Revisar disappears when the summary replaces it, so focus would fall to the body
    if (reviewing) {
      summaryRef.current?.focus();
    }
  }, [reviewing]);

  useEffect(() => {
    if (state.submission.phase === "success") {
      statusRef.current?.focus();
    }
  }, [state.submission.phase]);

  const handleChange = useCallback((field: StockFieldName, value: string) => {
    setState((current) => editStockField(current, field, value));
  }, []);

  const handleReview = useCallback(() => {
    const next = reviewStock(state);
    setState(next);
    if (next.step !== "confirming") {
      const { issues } = validateStockDraft(
        next.draft,
        next.target,
        next.today
      );
      focusLater(() => focus(firstInvalidStockField(next.action, issues)));
    }
  }, [focus, state]);
  const handleBack = useCallback(
    () => setState((current) => backToStockEditing(current)),
    []
  );
  const handleInformCost = useCallback(
    () => onInformCost?.(state.target),
    [onInformCost, state.target]
  );
  // the button that was touched leaves with its step: the question takes the focus, never the destructive button, so a
  // repeated Enter cannot discard; on the way back the focus returns to the button that asked
  const handleDiscardRequest = useCallback(() => {
    setState((current) => requestDiscardStock(current));
    focusLater(() => noticeRef.current?.focus());
  }, []);
  const handleDiscardCancel = useCallback(() => {
    setState((current) => cancelDiscardStock(current));
    focusLater(() => discardRequestRef.current?.focus());
  }, []);
  const handleDiscardConfirm = useCallback(() => {
    const fresh = discardLockedStock(state);
    if (fresh !== null) {
      setState(fresh);
      focusLater(() => focusEntry(fresh.action, fresh.target));
    }
  }, [focusEntry, state]);

  const refreshBalance = useCallback(
    async (failure: StockFailure) => {
      let balance: InventoryBalanceReadModel;
      try {
        balance = await readWithRetry(
          (signal) =>
            orpcClient.inventory.getBalance(
              { organizationId, variantId: target.variantId },
              { signal }
            ),
          { isCurrent: () => mounted.current }
        );
      } catch {
        // the list keeps its last read; the refusal on screen stops saying the balance was updated
        if (mounted.current) {
          setState((current) => markBalanceUnread(current, failure));
        }
        return;
      }
      setState((current) => retargetStock(current, balance));
      onBalance(balance, null);
    },
    [onBalance, organizationId, target.variantId]
  );

  /** Keeps the movement on this device; nothing is sent, so a failure here is definite. */
  const confirmOnDevice = useCallback(
    async (call: StockCall) => {
      const stores = local?.runtime.context() ?? null;
      try {
        if (!(local && stores)) {
          throw new Error("offline_runtime_unavailable");
        }
        const queued = await queueOfflineStock({ call, stores });
        setState((current) => stockSucceeded(current, queued, true));
        onBalance(queued.balance, null);
        local.runtime.localDataChanged();
        local.runtime.refreshCounts().catch(() => undefined);
        // sends it now when the connection came back since the render
        local.runtime.syncNow().catch(() => undefined);
      } catch (error) {
        setState((current) => stockQueueFailed(current, error));
        focusNotice();
      }
    },
    [focusNotice, local, onBalance]
  );

  const afterFailure = useCallback(
    (failure: StockFailure) => {
      if (failure.refreshBalance) {
        refreshBalance(failure).catch(() => undefined);
      }
      if (failure.reloadList) {
        onReloadList()
          ?.then((read) => {
            if (read && mounted.current) {
              setState((current) => markListRead(current, failure));
            }
          })
          .catch(() => undefined);
      }
    },
    [onReloadList, refreshBalance]
  );

  const handleConfirm = useCallback(async () => {
    if (inFlight.current) {
      return;
    }
    // read at the touch, before an attempt is created or locked
    const route = stockConfirmRoute(
      state,
      local !== undefined,
      browserConnection.isOnline()
    );
    if (route === "wait" || route === "refuse") {
      refuseWithoutConnection(state, route);
      return;
    }
    const prepared = prepareStockSubmission({
      createId: newId,
      organizationId,
      state,
    });
    setState(prepared.state);
    if (!prepared.ok) {
      return;
    }
    inFlight.current = true;
    try {
      const { call } = prepared;
      if (route === "device") {
        await confirmOnDevice(call);
        return;
      }
      let result: StockResult & { movement: { createdAt: string } };
      if (call.action === "receive") {
        result = await orpcClient.inventory.receiveStock(call.input);
      } else if (call.action === "count") {
        result = await orpcClient.inventory.inventoryCount(call.input);
      } else {
        result = await orpcClient.inventory.writeOffStock(call.input);
      }
      setState((current) => stockSucceeded(current, result));
      onBalance(
        result.balance,
        result.replayed ? null : result.movement.createdAt
      );
    } catch (error) {
      const failure = mapStockError(state.action, error);
      setState((current) => applyStockFailure(current, failure));
      focusNotice();
      afterFailure(failure);
    } finally {
      inFlight.current = false;
    }
  }, [
    afterFailure,
    confirmOnDevice,
    focusNotice,
    local,
    onBalance,
    organizationId,
    refuseWithoutConnection,
    state,
  ]);
  const handleConfirmEvent = useCallback(() => {
    handleConfirm().catch(() => undefined);
  }, [handleConfirm]);
  const handleSubmitForm = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (state.step === "confirming" || state.submission.phase === "locked") {
        handleConfirmEvent();
      } else {
        handleReview();
      }
    },
    [handleConfirmEvent, handleReview, state.step, state.submission.phase]
  );

  const block = stockActionBlock(action, state.target);
  const balanceText = targetBalanceText(state.target);
  const informCost =
    onInformCost && !local && receiveNeedsCost(action, state.target);
  const issues = visibleStockIssues(state);
  const errors: Partial<Record<StockFieldName, string>> = {};
  // one message per field: a refusal that belongs to a field replaces the local check there
  const refusal = stockFieldRefusal(state);
  if (refusal !== null) {
    errors[refusal.field] = refusal.message;
  }
  for (const found of issues) {
    errors[found.field] ??= found.message;
  }
  const { submission } = state;
  const locked = submission.phase === "locked";
  const confirming = state.step === "confirming" || locked;
  const submitting = submission.phase === "submitting";
  const blocked = block !== null;
  useFocusRefusedField(submission, focus);
  useRetireOfflineRefusal(
    isStockAwaitingConnection(state),
    setState,
    noticeRef,
    primaryRef
  );
  useEffect(() => {
    // The balance read after a refusal can leave nothing to act on: the field turns off, so focus moves to the panel.
    if (blocked) {
      focusPanelFromInside(panelRef.current);
    }
  }, [blocked]);

  if (submission.phase === "success") {
    return (
      <SuccessView
        fromSale={fromSale}
        onClose={onClose}
        prefix={prefix}
        statusRef={statusRef}
        submission={submission}
        title={labels.title}
      />
    );
  }

  return (
    <InsetBlock
      aria-labelledby={`${prefix}-title`}
      className="focus-ring grid gap-3"
      ref={panelRef}
      role="region"
      tabIndex={-1}
    >
      <div className="grid gap-0.5">
        <h3 className="text-section" id={`${prefix}-title`}>
          {labels.title}
        </h3>
        {standalone ? (
          <p className={SUPPORT_CLASS}>
            <MoneyText
              inline
              text={`${state.target.productName} · ${state.target.variantText}. ${balanceText}`}
            />
          </p>
        ) : null}
        <PanelOpenReason />
      </div>
      {state.target.archived ? (
        <Alert role="note" variant="warning">
          <TriangleAlertIcon aria-hidden="true" />
          <AlertDescription>
            Produto arquivado: o estoque ainda pode ser ajustado, mas ele não
            aparece para venda.
          </AlertDescription>
        </Alert>
      ) : null}
      {block ? (
        <Alert id={`${prefix}-block`} role="note" variant="warning">
          <TriangleAlertIcon aria-hidden="true" />
          <AlertDescription stacked>
            <p>
              <MoneyText inline text={block} />
            </p>
            {informCost ? (
              <Button
                aria-label={`Informar custo de ${state.target.productName}, ${state.target.variantText}`}
                onClick={handleInformCost}
                size="sm"
                type="button"
                variant="outline"
              >
                Informar custo
              </Button>
            ) : null}
          </AlertDescription>
        </Alert>
      ) : null}
      <form
        className="grid max-w-read gap-4"
        noValidate
        onSubmit={handleSubmitForm}
      >
        <FieldSet
          disabled={block !== null || locked || confirming || submitting}
        >
          <EditFields
            disabled={block !== null || locked || confirming || submitting}
            errors={errors}
            onChange={handleChange}
            prefix={prefix}
            state={state}
          />
        </FieldSet>
        {confirming ? (
          <section
            aria-label="Resumo da revisão"
            className="focus-ring grid gap-4 rounded-sm"
            ref={summaryRef}
            tabIndex={-1}
          >
            <Confirmation state={state} />
          </section>
        ) : null}
        {submission.phase === "failed" && submission.failure.field === null ? (
          <FailureNotice
            failure={submission.failure}
            key={offlineRefusals}
            ref={noticeRef}
          />
        ) : null}
        {submission.phase === "locked" ? (
          <LockedNotice
            confirmingDiscard={submission.confirmingDiscard}
            failure={submission.failure}
            onDiscardCancel={handleDiscardCancel}
            onDiscardConfirm={handleDiscardConfirm}
            ref={noticeRef}
          />
        ) : null}
        <Actions
          blockId={`${prefix}-block`}
          blocked={block !== null}
          closable={canCloseStock(state)}
          confirming={confirming}
          discardRequestRef={discardRequestRef}
          label={stockSubmitLabel(state)}
          locked={locked}
          onBack={handleBack}
          onClose={onClose}
          onConfirm={handleConfirmEvent}
          onDiscardRequest={
            submission.phase === "locked" && !submission.confirmingDiscard
              ? handleDiscardRequest
              : undefined
          }
          onReview={handleReview}
          primaryRef={primaryRef}
          submitting={submitting}
        />
      </form>
    </InsetBlock>
  );
}

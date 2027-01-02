import CheckIcon from "lucide-react/dist/esm/icons/check";
import ChevronDownIcon from "lucide-react/dist/esm/icons/chevron-down";
import CircleAlertIcon from "lucide-react/dist/esm/icons/circle-alert";
import PackagePlusIcon from "lucide-react/dist/esm/icons/package-plus";
import RefreshCwIcon from "lucide-react/dist/esm/icons/refresh-cw";
import TriangleAlertIcon from "lucide-react/dist/esm/icons/triangle-alert";
import {
  type ReactNode,
  type Ref,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { MASKED_SPOKEN, maskMoney, useHiddenValues } from "@/lib/hidden-values";
import { cn } from "@/lib/utils";
import { Alert, AlertDescription, AlertTitle } from "@/ui/alert";
import { Block } from "@/ui/block";
import { Button, WRAPPING_LINK_CLASS } from "@/ui/button";
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from "@/ui/collapsible";
import { EmptyState } from "@/ui/empty-state";
import { HelpTip } from "@/ui/help-tip";
import { MoneyText } from "@/ui/hidden-values";
import { InlineConfirm } from "@/ui/inline-confirm";
import { LinkButton } from "@/ui/link-button";
import { ResultAlert } from "@/ui/result-notice";
import { ActionStrip } from "@/ui/action-strip";
import { HELP_HREF, SUBSCRIPTION_HREF } from "../app-shell/navigation-model";
import { STOCK_HREF, variantEntryHref } from "../inventory/stock-entry-link";
import { countText, pluralWord } from "../lib/count-text";
import { focusIsLost } from "../lib/focus";
import { RETRY_TEXT } from "../lib/retry-text";
import {
  ScreenTitle,
  type TitleBack,
  TitleLine,
} from "../app-shell/screen-title";
import {
  type AttentionAction,
  type AttentionItem,
  type AttentionSummary,
  type CardLine,
  discardWarning,
  soleVariantOf,
  UNLISTED_REFUSAL,
} from "./attention";
import {
  isBrowserFailure,
  PLAN_REFUSED_REASON,
} from "./runtime/offline-runtime";
import { type RedoLineProblem, redoProblemText } from "./sale-redo";

export interface RedoProblem {
  commandId: string;
  /** The lines that stopped the form from being filled; empty when the message says it all. */
  lines: readonly RedoLineProblem[];
  message: string;
}

/**
 * The panel of operations that need attention (plan PR58). It lists what the
 * server refused, says why in plain words and offers only the actions that are
 * honest for each cause. There is deliberately no button that forces the
 * synchronization: nothing here applies a refused operation anyway.
 *
 * Discarding is a two-step action: the first click says what will be lost, the
 * second confirms. The panel holds no data of its own; the owner of the outbox
 * passes the summary and the handlers.
 */
export interface AttentionPanelProps {
  /** The commands being resolved right now (the buttons of their cards are disabled). */
  busyCommandIds?: ReadonlySet<string>;
  /** Who can adjust the stock is offered the way to the Estoque on a sale refused for lack of it. */
  canAdjustStock?: boolean;
  /** What the last attempt to resolve an item said, drawn inside the card of that item. */
  error?: CardNotices<AttentionError>;
  onDiscard: (item: AttentionItem) => void;
  onRedo?: (item: AttentionItem) => void;
  onResubmit: (item: AttentionItem) => void;
  /** What the sign-out has to say (its failure, the work it would lose), under the list. */
  notices?: ReactNode;
  onSignInAgain: (item: AttentionItem) => void;
  /** Why "Refazer esta venda" did not open Vender, shown in the card of that sale. */
  redoProblem?: CardNotices<RedoProblem>;
  /** What each refused sale had, by command; a card without an entry is drawn without the list. */
  saleLines?: ReadonlyMap<string, readonly CardLine[]> | undefined;
  /** The last command that ended, once the queue was read again: the focus it dropped is put back. */
  settled?: AttentionSettled | null;
  /** The focus of `settled` was decided: the owner forgets it, so a later mount of the panel does not repeat it. */
  onSettledHandled?: () => void;
  /** A sign-out is under way: "Sair e entrar de novo" is off in every card. */
  signingOut?: boolean;
  /** The product of each refused stock movement, by command; a card without an entry is drawn without it. */
  stockProducts?: ReadonlyMap<string, string> | undefined;
  summary: AttentionSummary;
  /** The name of each variant on this device; a link to one without it is read as the plain action. */
  variantNames?: ReadonlyMap<string, string> | undefined;
}

export interface AttentionError {
  commandId: string;
  message: string;
}

/** The notice of one card, or of several cards at once. */
type CardNotices<T> = T | readonly T[] | null;

const isList = <T,>(notices: T | readonly T[]): notices is readonly T[] =>
  Array.isArray(notices);

function noticeFor<T extends { commandId: string }>(
  notices: CardNotices<T>,
  commandId: string
): T | null {
  if (notices === null) {
    return null;
  }
  const all = isList(notices) ? notices : [notices];
  return all.find((notice) => notice.commandId === commandId) ?? null;
}

/** A command of one card has ended: where the focus goes if the person did not move it elsewhere meanwhile. */
export interface AttentionSettled {
  /** The button that started the command; the focus comes back to it when the card stays without a notice. */
  buttonId: string;
  commandId: string;
  /** The card says why in its own notice. */
  failed: boolean;
}

const ACTION_LABEL: Record<AttentionAction, string> = {
  discard: "Descartar…",
  redo_sale: "Refazer esta venda",
  resubmit: "Reenviar venda",
  resubmit_without_profile: "Reenviar sem forma de receber",
  retry: RETRY_TEXT,
  open_subscription: "Ver Assinatura",
  sign_in_again: "Sair e entrar de novo",
};

/** The causes about the account or the plan, not about the data: they are said in the error tone. */
const ACCOUNT_CAUSES: ReadonlySet<AttentionItem["cause"]> = new Set([
  "authorization_revoked",
  "entitlement_changed",
  "session_changed",
]);

const actionLabel = (action: AttentionAction, item: AttentionItem) =>
  action === "discard" && item.redone
    ? "Descartar a venda recusada…"
    : ACTION_LABEL[action];

const isResubmission = (action: AttentionAction) =>
  action === "resubmit" ||
  action === "resubmit_without_profile" ||
  action === "retry";

const discardButtonId = (item: AttentionItem) =>
  `attention-discard-${item.commandId}`;

/** The button of a card that starts a command, for the focus to return to it. */
export function commandButtonId(
  item: AttentionItem,
  kind: "discard" | "redo" | "resubmit"
): string {
  if (kind === "discard") {
    return discardButtonId(item);
  }
  const action =
    kind === "redo"
      ? "redo_sale"
      : (item.actions.find(isResubmission) ?? "resubmit");
  return `attention-${action}-${item.commandId}`;
}

/** The button that starts a sign-out: the focus comes back to it when the sign-out is not done. */
export const signInAgainButtonId = (commandId: string) =>
  `attention-sign-in-${commandId}`;

function buttonIdOf(action: AttentionAction, item: AttentionItem): string {
  if (action === "discard") {
    return discardButtonId(item);
  }
  return action === "sign_in_again"
    ? signInAgainButtonId(item.commandId)
    : `attention-${action}-${item.commandId}`;
}

/** The frame of the page of attention: the title, with the (i) that says what the page holds. */
export function AttentionFrame({
  back,
  children,
  titleRef,
  withHelp = true,
}: {
  back?: TitleBack;
  children: ReactNode;
  titleRef?: Ref<HTMLHeadingElement>;
  withHelp?: boolean;
}) {
  const title = (
    <ScreenTitle
      help={
        withHelp ? (
          <HelpTip about="Pendências">
            O que não foi aceito no envio e precisa de você.
          </HelpTip>
        ) : undefined
      }
      id="attention-title"
      ref={titleRef}
      tabIndex={-1}
    >
      Pendências
    </ScreenTitle>
  );
  return (
    <div className="grid max-w-read gap-4">
      <header className="grid gap-1">
        {back ? <TitleLine back={back}>{title}</TitleLine> : title}
      </header>
      {children}
    </div>
  );
}

/** A state of the page that is one line in a card: the offline mode off or still getting ready. */
export function AttentionStateCard({
  children,
  role,
}: {
  children: ReactNode;
  role?: "status" | undefined;
}) {
  return (
    <Block role={role} variant="plain">
      <p className="text-center text-muted-foreground">{children}</p>
    </Block>
  );
}

export const OFFLINE_UNAVAILABLE_TITLE = "Uso sem conexão indisponível";
export const OFFLINE_PLAN_REASON = "Usar sem conexão faz parte do plano Pro.";
/** The first sentence of the text of Aparelhos for the same cause. */
export const OFFLINE_BROWSER_REASON =
  "Este navegador não conseguiu preparar o uso sem conexão.";
export const OFFLINE_NEUTRAL_REASON =
  "O uso sem conexão não está disponível neste aparelho agora.";
const HOME_HREF = "/";

function unavailableSentence(reason: string | null): string {
  if (reason === PLAN_REFUSED_REASON) {
    return OFFLINE_PLAN_REASON;
  }
  return isBrowserFailure(reason)
    ? OFFLINE_BROWSER_REASON
    : OFFLINE_NEUTRAL_REASON;
}

/**
 * Pendências on a device where the offline mode is not available: the title with the arrow back to the app, and why. The
 * subtitle promises a list of refused records, which this device cannot read, so it is left out.
 */
export function AttentionUnavailable({ reason }: { reason: string | null }) {
  return (
    <AttentionFrame
      back={{ href: HOME_HREF, label: "Voltar para o Início" }}
      withHelp={false}
    >
      <Alert variant="warning">
        <TriangleAlertIcon aria-hidden="true" />
        <AlertTitle>{OFFLINE_UNAVAILABLE_TITLE}</AlertTitle>
        <AlertDescription>{unavailableSentence(reason)}</AlertDescription>
      </Alert>
    </AttentionFrame>
  );
}

interface ActionButtonProps {
  action: AttentionAction;
  busy: boolean;
  item: AttentionItem;
  onAct: (action: AttentionAction) => void;
  /** The first action of the card is the way forward; the others weigh less, as text. */
  primary: boolean;
}

/** One button per line on a phone, so a long label never wraps differently from the one beside it. */
const ACTION_WIDTH = "max-[39.99rem]:w-full";

function ActionButton({
  action,
  busy,
  item,
  onAct,
  primary,
}: ActionButtonProps) {
  const act = useCallback(() => onAct(action), [action, onAct]);
  if (action === "open_subscription") {
    return (
      <LinkButton
        className={ACTION_WIDTH}
        href={SUBSCRIPTION_HREF}
        variant={primary ? "outline" : "ghost"}
      >
        {ACTION_LABEL[action]}
      </LinkButton>
    );
  }
  let variant: "default" | "destructive" | "ghost" | "outline" = "ghost";
  if (action === "discard") {
    variant = "destructive";
  } else if (primary) {
    variant =
      isResubmission(action) || action === "redo_sale" ? "default" : "outline";
  }
  return (
    <Button
      className={ACTION_WIDTH}
      disabled={busy}
      id={buttonIdOf(action, item)}
      onClick={act}
      type="button"
      variant={variant}
    >
      {actionLabel(action, item)}
    </Button>
  );
}

/**
 * The way to the stock of a sale refused for lack of it: the entry of its only variant, or the Estoque when there is
 * more than one, since the refusal does not say which one lacks.
 */
function StockShortcut({
  item,
  variantNames,
}: {
  item: AttentionItem;
  variantNames: ReadonlyMap<string, string> | undefined;
}) {
  const variantId = soleVariantOf(item);
  const name = variantId ? variantNames?.get(variantId) : undefined;
  return (
    <LinkButton
      className={cn(WRAPPING_LINK_CLASS, "min-h-ctl-md py-1", ACTION_WIDTH)}
      href={variantId ? variantEntryHref(variantId) : STOCK_HREF}
      size="sm"
      variant="outline"
    >
      {variantId ? (
        <>
          <PackagePlusIcon aria-hidden="true" data-icon="inline-start" />
          Dar entrada no estoque
          {name ? (
            <span className="sr-only">
              {" "}
              de <MoneyText inline text={name} />
            </span>
          ) : null}
        </>
      ) : (
        "Ver estoque"
      )}
    </LinkButton>
  );
}

interface ItemCardProps {
  busy: boolean;
  canAdjustStock: boolean;
  errorMessage: string | null;
  item: AttentionItem;
  lines: readonly CardLine[] | undefined;
  onDiscard: (item: AttentionItem) => void;
  onRedo: (item: AttentionItem) => void;
  onResubmit: (item: AttentionItem) => void;
  onSignInAgain: (item: AttentionItem) => void;
  product: string | undefined;
  redoProblem: RedoProblem | null;
  registerNotice: (commandId: string, node: HTMLElement | null) => void;
  signingOut: boolean;
  variantNames: ReadonlyMap<string, string> | undefined;
}

function ItemCard({
  busy,
  canAdjustStock,
  errorMessage,
  item,
  lines,
  onDiscard,
  onRedo,
  onResubmit,
  onSignInAgain,
  product,
  redoProblem,
  registerNotice,
  signingOut,
  variantNames,
}: ItemCardProps) {
  const [confirming, setConfirming] = useState(false);
  const { commandId } = item;
  const noticeRef = useCallback(
    (node: HTMLDivElement | null) => registerNotice(commandId, node),
    [commandId, registerNotice]
  );
  const [hidden] = useHiddenValues();
  const account = ACCOUNT_CAUSES.has(item.cause);
  const Icon = account ? CircleAlertIcon : TriangleAlertIcon;
  const act = useCallback(
    (action: AttentionAction) => {
      if (action === "discard") {
        setConfirming(true);
      } else if (action === "redo_sale") {
        onRedo(item);
      } else if (isResubmission(action)) {
        onResubmit(item);
      } else {
        onSignInAgain(item);
      }
    },
    [item, onRedo, onResubmit, onSignInAgain]
  );
  const keep = useCallback(() => setConfirming(false), []);
  const opener = useCallback(
    () => document.getElementById(discardButtonId(item)),
    [item]
  );
  const confirmDiscard = useCallback(() => {
    setConfirming(false);
    onDiscard(item);
  }, [item, onDiscard]);
  return (
    <li data-cause={item.cause} data-command-id={item.commandId}>
      <Block className="gap-3" variant="plain">
        <div className="flex items-start gap-2">
          <Icon
            aria-hidden="true"
            className={cn(
              "mt-0.5 size-4 shrink-0",
              account ? "text-destructive" : "text-warning"
            )}
          />
          <h2 className="text-section [overflow-wrap:anywhere]">
            <MoneyText inline text={item.title} />
          </h2>
        </div>
        {item.blocksQueue ? (
          <p className="font-medium text-support text-warning">
            Trava a fila. O resto espera por ele.
          </p>
        ) : null}
        <p className="text-pretty [overflow-wrap:anywhere]">{item.detail}</p>
        {product ? (
          <p className="[overflow-wrap:anywhere]">
            <MoneyText inline text={product} />
          </p>
        ) : null}
        {lines ? (
          <ul
            aria-label="Itens desta venda"
            className="grid list-disc gap-1 pl-5"
          >
            {lines.map((line) => (
              <li className="[overflow-wrap:anywhere]" key={line.key}>
                <MoneyText inline text={line.text} />
              </li>
            ))}
          </ul>
        ) : null}
        <Collapsible className="-ml-1.25">
          <CollapsibleTrigger
            className="group/details"
            render={
              <Button
                aria-label={`Detalhes de ${
                  hidden ? maskMoney(item.title, MASKED_SPOKEN) : item.title
                }`}
                className="px-1"
                size="sm"
                variant="ghost"
              />
            }
          >
            Detalhes
            <ChevronDownIcon
              aria-hidden="true"
              className="motion-full:transition-transform group-data-[panel-open]/details:rotate-180"
              data-icon="inline-end"
            />
          </CollapsibleTrigger>
          <CollapsiblePanel
            className="pt-1 pl-1.25 font-mono text-muted-foreground text-xs [overflow-wrap:anywhere]"
            keepMounted
          >
            Código: {item.code}
          </CollapsiblePanel>
        </Collapsible>
        {confirming ? (
          <InlineConfirm
            action="descarte"
            busy={busy}
            confirmLabel="Confirmar descarte"
            keepLabel="Manter registro"
            object={hidden ? maskMoney(item.title, MASKED_SPOKEN) : item.title}
            onConfirm={confirmDiscard}
            onKeep={keep}
            opener={opener}
          >
            {discardWarning(item)}
          </InlineConfirm>
        ) : (
          <div className="grid gap-2 min-[40rem]:flex min-[40rem]:flex-wrap min-[40rem]:gap-3">
            {canAdjustStock &&
            item.kind === "sale" &&
            item.cause === "insufficient_stock" ? (
              <StockShortcut item={item} variantNames={variantNames} />
            ) : null}
            {item.actions.map((action, position) => (
              <ActionButton
                action={action}
                busy={busy || (action === "sign_in_again" && signingOut)}
                item={item}
                key={action}
                onAct={act}
                primary={position === 0}
              />
            ))}
          </div>
        )}
        {errorMessage ? (
          <ResultAlert ref={noticeRef} tone="error">
            {errorMessage}
          </ResultAlert>
        ) : null}
        {redoProblem ? (
          <Alert
            className="focus-ring"
            ref={errorMessage ? undefined : noticeRef}
            tabIndex={errorMessage ? undefined : -1}
            variant="destructive"
          >
            <CircleAlertIcon aria-hidden="true" />
            <AlertDescription stacked>
              <p>{redoProblem.message}</p>
              {redoProblem.lines.length > 0 ? (
                <ul className="grid list-disc gap-1 pl-5">
                  {redoProblem.lines.map((line) => (
                    <li
                      className="[overflow-wrap:anywhere]"
                      key={`${line.kind}:${line.label}`}
                    >
                      <MoneyText inline text={redoProblemText(line)} />
                    </li>
                  ))}
                </ul>
              ) : null}
            </AlertDescription>
          </Alert>
        ) : null}
      </Block>
    </li>
  );
}

/** "2 registros recusados · 1 na fila atrás deles": the refused, then the ones waiting behind them. */
export function refusedText(summary: AttentionSummary): string {
  const refused = summary.items.length;
  const text = countText(refused, "registro recusado", "registros recusados");
  return summary.waitingBehind > 0
    ? `${text} · ${summary.waitingBehind} na fila atrás ${pluralWord(refused, "dele", "deles")}`
    : text;
}

const waitingText = (waiting: number) =>
  `${countText(waiting, "alteração guardada", "alterações guardadas")} neste aparelho ainda ${pluralWord(waiting, "espera", "esperam")} o envio. Nada foi recusado.`;

/** The card of a list with no refused record: it says all was accepted only when nothing is left to send. */
function NothingListed({ summary }: { summary: AttentionSummary }) {
  const { unlistedRefusals = 0, waiting = 0 } = summary;
  // a refusal the list does not show makes the other two cards false
  if (unlistedRefusals > 0) {
    return (
      <EmptyState
        afterRead
        icon={TriangleAlertIcon}
        support={UNLISTED_REFUSAL.support}
        title={UNLISTED_REFUSAL.title}
      >
        <LinkButton href={HELP_HREF} variant="outline">
          Ajuda e contato
        </LinkButton>
      </EmptyState>
    );
  }
  return waiting > 0 ? (
    <EmptyState
      afterRead
      icon={RefreshCwIcon}
      support={waitingText(waiting)}
      title="Ainda falta enviar."
    />
  ) : (
    <EmptyState
      afterRead
      icon={CheckIcon}
      support="Tudo o que foi feito sem conexão foi aceito."
      title="Nenhuma pendência de envio."
    />
  );
}

const noRedo = () => undefined;
const NONE_BUSY: ReadonlySet<string> = new Set();

/**
 * The pressed button may be gone once the card changes its actions: the card's own first action takes the focus.
 * The card is looked up only in the panel's list, so a same-id item elsewhere in the page never takes it.
 */
function firstButtonOfCard(
  list: HTMLElement | null,
  commandId: string
): HTMLElement | null {
  const card = Array.from(
    list?.querySelectorAll<HTMLElement>("li[data-command-id]") ?? []
  ).find((candidate) => candidate.dataset.commandId === commandId);
  return (
    card?.querySelector<HTMLElement>(
      'button[id^="attention-"]:not(:disabled)'
    ) ??
    card?.querySelector<HTMLElement>("button:not(:disabled)") ??
    null
  );
}

export function AttentionPanel({
  busyCommandIds = NONE_BUSY,
  canAdjustStock = false,
  error = null,
  notices = null,
  onDiscard,
  onRedo = noRedo,
  onResubmit,
  onSettledHandled = noRedo,
  onSignInAgain,
  redoProblem = null,
  saleLines,
  settled = null,
  signingOut = false,
  stockProducts,
  summary,
  variantNames,
}: AttentionPanelProps) {
  const title = useRef<HTMLHeadingElement>(null);
  const cards = useRef<HTMLUListElement>(null);
  const cardNotices = useRef(new Map<string, HTMLElement>());
  const registerNotice = useCallback(
    (commandId: string, node: HTMLElement | null) => {
      if (node) {
        cardNotices.current.set(commandId, node);
      } else {
        cardNotices.current.delete(commandId);
      }
    },
    []
  );
  const { items } = summary;
  useEffect(() => {
    if (!settled) {
      return;
    }
    onSettledHandled();
    const pressed = document.getElementById(settled.buttonId);
    if (!focusIsLost() && document.activeElement !== pressed) {
      return;
    }
    const there = items.some((item) => item.commandId === settled.commandId);
    let target: HTMLElement | null = pressed;
    if (!there) {
      target = title.current;
    } else if (settled.failed) {
      target = cardNotices.current.get(settled.commandId) ?? pressed;
    }
    target ??=
      firstButtonOfCard(cards.current, settled.commandId) ?? title.current;
    target?.focus();
  }, [items, onSettledHandled, settled]);
  if (summary.items.length === 0) {
    return (
      <AttentionFrame titleRef={title}>
        <NothingListed summary={summary} />
        {notices}
      </AttentionFrame>
    );
  }
  return (
    <AttentionFrame titleRef={title}>
      <ActionStrip>
        <span className="block text-pretty">{refusedText(summary)}</span>
      </ActionStrip>
      <ul className="grid gap-3" ref={cards}>
        {summary.items.map((item) => (
          <ItemCard
            busy={busyCommandIds.has(item.commandId)}
            canAdjustStock={canAdjustStock}
            errorMessage={noticeFor(error, item.commandId)?.message ?? null}
            item={item}
            key={item.commandId}
            lines={saleLines?.get(item.commandId)}
            onDiscard={onDiscard}
            onRedo={onRedo}
            onResubmit={onResubmit}
            onSignInAgain={onSignInAgain}
            product={stockProducts?.get(item.commandId)}
            redoProblem={noticeFor(redoProblem, item.commandId)}
            registerNotice={registerNotice}
            signingOut={signingOut}
            variantNames={variantNames}
          />
        ))}
      </ul>
      {notices}
    </AttentionFrame>
  );
}

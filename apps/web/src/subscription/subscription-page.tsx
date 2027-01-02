import type { BillingPlanView } from "@polaris/contracts";
import {
  type Ref,
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { focusIsLost } from "@/lib/focus";
import { cn } from "@/lib/utils";
import { Alert, AlertDescription } from "@/ui/alert";
import { Button, WRAPPING_LINK_CLASS } from "@/ui/button";
import { ResultAlert } from "@/ui/result-notice";
import { SUPPORT_CLASS } from "@/ui/title-class";
import { useConnectionNoticeForm } from "../app-shell/connection-required-notice";
import { useSignedInUser } from "../app-shell/signed-in-email";
import { canManageBilling } from "../lib/billing-access";
import { useConnectionReturn, workerAnswers } from "../lib/browser-connection";
import { useCurrentOrganization } from "../lib/current-organization";
import { orpcClient } from "../lib/orpc";
import { planRead } from "../lib/plan-read";
import { readWithRetry } from "../lib/read-with-retry";
import { isConnectionFailure } from "../lib/rpc-error";
import { useFocusTitleWhenGone } from "../lib/use-focus-title-when-gone";
import { useIsMobile } from "../lib/use-mobile";
import { useNow } from "../lib/use-now";
import { browserKeyValues } from "../offline/runtime/browser-key-values";
import { forgetPlanRefusals } from "../offline/runtime/offline-runtime";
import { rememberPlanNotice } from "./plan-notice";
import {
  abandonedCheckoutText,
  type CheckoutReturn,
  checkoutRefusal,
  checkoutReturnOf,
  OWNER_ONLY_TEXT,
  planHeadline,
  REREAD_EVERY_MS,
  REREAD_FOR_MS,
  type Refusal,
  readRefusal,
  safeProviderUrl,
  UNCONFIRMED_RETURN_TEXT,
  waitsForProvider,
} from "./subscription-model";
import {
  awaitsRefundFact,
  type CommandDialog,
  type CommandOutcome,
  PlanActions,
  RefundRetry,
} from "./subscription-commands";
import { type CheckoutRequest, OfferCard } from "./subscription-offer";
import {
  focusHeading,
  OFFER_TITLE_ID,
  PIX_TITLE_ID,
  PlanCard,
  PlanLoadError,
  PlanLoading,
  ProTeaser,
  SubscriptionFooter,
} from "./subscription-parts";
import {
  CardConfirming,
  type PixHandoff,
  PixWaiting,
  WAITING_MARK,
  WaitingLine,
  useFocusHeldWhileWaiting,
} from "./subscription-waiting";
import { ScreenTitle, TitleLine } from "../app-shell/screen-title";

function Title({ titleRef }: { titleRef?: Ref<HTMLHeadingElement> }) {
  const phone = useIsMobile();
  return (
    <TitleLine tabNamesIt={!phone}>
      <ScreenTitle ref={titleRef} tabIndex={-1}>
        Assinatura
      </ScreenTitle>
    </TitleLine>
  );
}

/** The screen for someone who may not open it: what it is not, and nothing to do (AS-19). */
function Unavailable({ text }: { text: string }) {
  return (
    <div className="grid gap-4">
      <Title />
      <Alert>
        <AlertDescription>{text}</AlertDescription>
      </Alert>
    </div>
  );
}

/**
 * The Assinatura (corte assinatura-e-cancelar, B): only for whom has `billing:manage`, with the
 * billing self-service on. The server says the same (`FORBIDDEN billing_manage_required`, `NOT_FOUND`): the screen
 * only does not ask.
 */
export function SubscriptionPage() {
  const { billingSelfService, organization, organizationId } =
    useCurrentOrganization();
  if (!billingSelfService) {
    return <Unavailable text="A assinatura não está disponível agora." />;
  }
  if (!canManageBilling(billingSelfService, organization.role)) {
    return <Unavailable text={OWNER_ONLY_TEXT} />;
  }
  return (
    <SubscriptionScreen key={organizationId} organizationId={organizationId} />
  );
}

/** The return of the card's page, read once: the address keeps it for a reload, and it leaves no trace elsewhere. */
function useCheckoutReturn(): CheckoutReturn | null {
  return useMemo(() => checkoutReturnOf(window.location.search), []);
}

/** The plan as the server reads it now: each read supersedes the one before; a cut read is said by the shell. */
function usePlan(organizationId: string) {
  const [plan, setPlan] = useState<BillingPlanView | null>(null);
  const [loadError, setLoadError] = useState<Refusal | null>(null);
  const [loading, setLoading] = useState(true);
  // the plan that did not load because the tab is offline: the return of the connection reads it
  const [stale, setStale] = useState(false);
  const latestRead = useRef(0);
  // a second touch lands before React draws the loading state
  const reading = useRef<boolean>(false);

  const load = useCallback(async () => {
    latestRead.current += 1;
    const read = latestRead.current;
    reading.current = true;
    setLoading(true);
    try {
      const token = planRead.begin();
      const next = await readWithRetry(
        (signal) => orpcClient.billing.readPlan({ organizationId }, { signal }),
        { isCurrent: () => read === latestRead.current }
      );
      if (read === latestRead.current) {
        planRead.remember(organizationId, next, token);
        setPlan(next);
        setLoadError(null);
        setStale(false);
        rememberPlanNotice(organizationId, next);
      }
    } catch (error) {
      const offline = isConnectionFailure(error) && !(await workerAnswers());
      if (read === latestRead.current) {
        // offline, the shell's notice says it; nothing of before is shown as the plan of now (AS-8)
        setStale(offline);
        setLoadError(offline ? null : readRefusal(error));
      }
    } finally {
      if (read === latestRead.current) {
        reading.current = false;
        setLoading(false);
      }
    }
  }, [organizationId]);

  useEffect(() => {
    load().catch(() => undefined);
    return () => {
      latestRead.current += 1;
    };
  }, [load]);

  const retry = useCallback(() => {
    if (reading.current) {
      return;
    }
    // with no plan to show, the loading takes the error's place; with one, the error stays and its button says it reads
    if (plan === null) {
      setLoadError(null);
    }
    load().catch(() => undefined);
  }, [load, plan]);

  return { load, loadError, loading, plan, retry, stale };
}

/**
 * While the plan waits for the provider's fact, it is read again every 5 s for 2 min; then the screen says so and
 * offers "Atualizar" (T-1). The clock starts with the wait and stops with it; "Atualizar" starts it again.
 */
function useRereadWhileWaiting(input: {
  load: () => Promise<void>;
  /** A read that failed stops the reading: its alert has "Tentar novamente". */
  paused: boolean;
  plan: BillingPlanView | null;
  waiting: boolean;
}) {
  const { load, paused, plan, waiting } = input;
  const [waitedOut, setWaitedOut] = useState(false);
  const waitingSince = useRef<number | null>(null);
  useEffect(() => {
    if (!waiting) {
      waitingSince.current = null;
      setWaitedOut(false);
      return;
    }
    if (paused || plan === null) {
      return;
    }
    waitingSince.current ??= Date.now();
    if (Date.now() - waitingSince.current >= REREAD_FOR_MS) {
      setWaitedOut(true);
      return;
    }
    const timer = window.setTimeout(() => {
      load().catch(() => undefined);
    }, REREAD_EVERY_MS);
    return () => window.clearTimeout(timer);
    // `plan` too: each answer schedules the next read
  }, [waiting, paused, load, plan]);
  const restart = useCallback(() => {
    waitingSince.current = null;
    setWaitedOut(false);
  }, []);
  return { restart, waitedOut };
}

/**
 * What the screen shows around the plan: the offer (a Free store, or one waiting for the method that chose to start
 * again or came back from the card's page without paying), or the confirmation of the card's return.
 */
function screenParts(input: {
  choosingAgain: boolean;
  pix: PixHandoff | null;
  plan: BillingPlanView | null;
  returned: CheckoutReturn | null;
  waitedOut: boolean;
  waiting: boolean;
}) {
  const { choosingAgain, pix, plan, returned, waitedOut, waiting } = input;
  const choosing =
    choosingAgain || returned === "cancelada" || returned === "expirada";
  // a Free store whose fact did not come in 2 min gets the offer back: an old tab or a bookmark with
  // `?retorno=concluida` must not hide it for good (a checkout already paid is refused with its own text)
  const stillFree =
    plan !== null &&
    (plan.state === "free" || plan.state === "free_over_limit");
  const confirming =
    plan !== null &&
    returned === "concluida" &&
    waiting &&
    pix === null &&
    !choosingAgain &&
    !(waitedOut && stillFree);
  // the offer is back with the notice: the person may have paid already, and must not pay twice
  const unconfirmed =
    plan !== null &&
    returned === "concluida" &&
    waitedOut &&
    stillFree &&
    pix === null;
  const showOffer =
    plan !== null &&
    !confirming &&
    pix === null &&
    (plan.state === "free" ||
      plan.state === "free_over_limit" ||
      (plan.state === "trial_setup" && choosing));
  const waitingShown =
    confirming || pix !== null || (plan?.state === "trial_setup" && !choosing);
  return { choosing, confirming, showOffer, unconfirmed, waitingShown };
}

function grantsPro(plan: BillingPlanView | null): boolean {
  return (
    plan !== null &&
    (plan.state === "trialing" ||
      plan.state === "active" ||
      plan.state === "grace")
  );
}

const START_AGAIN_TEXT: Record<
  NonNullable<BillingPlanView["method"]>,
  string
> = {
  card: "Se você concluiu na página do Asaas, não assine de novo. Se não concluiu, comece de novo.",
  pix_automatic:
    "Se você já autorizou no app do banco, não gere outro. Se não autorizou, comece de novo para gerar um código.",
};

/** The part of the plan's card that waits for the provider: Pix to approve, or the method. */
function WaitingPart({
  method,
  onChooseAgain,
  onReread,
  pix,
  waitingForMethod,
  waitedOut,
}: {
  method: BillingPlanView["method"];
  /** `method`: the one the offer comes back with, or null for the offer as it always opens. */
  onChooseAgain: (method: BillingPlanView["method"]) => void;
  onReread: () => void;
  pix: PixHandoff | null;
  waitingForMethod: boolean;
  waitedOut: boolean;
}) {
  const startAgain = useCallback(
    () => onChooseAgain(method),
    [method, onChooseAgain]
  );
  const chooseOther = useCallback(() => onChooseAgain(null), [onChooseAgain]);
  if (pix !== null) {
    return (
      <PixWaiting
        handoff={pix}
        onChooseAgain={chooseOther}
        onReread={onReread}
        waitedOut={waitedOut}
      />
    );
  }
  if (!waitingForMethod) {
    return null;
  }
  return (
    <div className="grid gap-2 border-t pt-(--card-spacing)" {...WAITING_MARK}>
      <WaitingLine
        onReread={onReread}
        text="Esta tela atualiza sozinha quando o banco aprovar."
        waitedOut={waitedOut}
      />
      {method === null ? null : (
        <p className={cn(SUPPORT_CLASS, "m-0 text-pretty")}>
          {START_AGAIN_TEXT[method]}
        </p>
      )}
      <div>
        <Button
          className={cn(WRAPPING_LINK_CLASS, "-ml-1.25 px-1")}
          onClick={startAgain}
          size="sm"
          type="button"
          variant="ghost"
        >
          {method === null
            ? "Escolher outra forma de pagamento"
            : "Começar de novo"}
        </Button>
      </div>
    </div>
  );
}

/** The checkout the offer starts: the card leaves for the provider's page, Pix Automático shows its code here. */
function useCheckout(input: {
  afterPix: (handoff: PixHandoff) => void;
  online: boolean;
  organizationId: string;
}) {
  const { afterPix, online, organizationId } = input;
  const [pending, setPending] = useState(false);
  // the page left for the provider's: only then does coming back free the button
  const redirected = useRef(false);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const start = useCallback(
    async (request: CheckoutRequest) => {
      if (pending || !online) {
        return;
      }
      setPending(true);
      setRefusal(null);
      try {
        const { handoff } = await orpcClient.billing.startCheckout({
          ...request,
          organizationId,
        });
        if (handoff.kind === "redirect") {
          const url = safeProviderUrl(handoff.url);
          if (url !== null) {
            // the button stays off until the page leaves: a second click opens no second checkout (AS-18)
            redirected.current = true;
            window.location.assign(url);
            return;
          }
          setRefusal(checkoutRefusal(null));
        } else {
          afterPix({ emv: handoff.emv, url: safeProviderUrl(handoff.url) });
        }
      } catch (error) {
        setRefusal(checkoutRefusal(error));
      }
      setPending(false);
    },
    [afterPix, online, organizationId, pending]
  );
  // back from the provider's page through the browser's history (bfcache): the page left, the button works again
  useEffect(() => {
    const onShow = (event: PageTransitionEvent) => {
      if (event.persisted && redirected.current) {
        redirected.current = false;
        setPending(false);
      }
    };
    // an installed app opens the provider's page over itself: coming back to it, the button works again
    const onVisible = () => {
      if (document.visibilityState === "visible" && redirected.current) {
        redirected.current = false;
        setPending(false);
      }
    };
    window.addEventListener("pageshow", onShow);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("pageshow", onShow);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
  const clearRefusal = useCallback(() => setRefusal(null), []);
  return { clearRefusal, pending, refusal, start };
}

/** The longest wait `setTimeout` takes (about 24.8 days); a later end is read again on the next read. */
const LONGEST_TIMER_MS = 2_147_483_647;

/**
 * The plan is read again just after the server's end of the refund window, so the button leaves and the footer says
 * the day it ended (the client counts no window: the server's `until` and its next read decide).
 */
function useRereadAtRefundEnd(
  plan: BillingPlanView | null,
  load: () => Promise<void>
) {
  const until =
    plan === null || plan.refundPending ? null : (plan.refund?.until ?? null);
  useEffect(() => {
    if (until === null) {
      return;
    }
    const wait = new Date(until).getTime() + 1000 - Date.now();
    if (wait <= 0 || wait > LONGEST_TIMER_MS) {
      return;
    }
    const timer = window.setTimeout(() => {
      load().catch(() => undefined);
    }, wait);
    return () => window.clearTimeout(timer);
  }, [load, until]);
}

/**
 * Whether the person left the scroll where it was: it is the same, or a page that got shorter pulled it back, which
 * leaves it at the page's new end. Anywhere else, the person scrolled and the page is not moved.
 */
function isScrollUntouched(left: number): boolean {
  const end = document.documentElement.scrollHeight - window.innerHeight;
  return (
    window.scrollY === left ||
    (window.scrollY < left && window.scrollY >= end - 1)
  );
}

/**
 * The three moves that take away the control that had the focus: the Pix code made (the offer leaves, the Pix block
 * comes), the method chosen again (the button leaves, the offer comes), and the plan granted (the waiting leaves).
 * The focus moves only if it was lost, and for the grant only if it was inside the waiting before.
 */
function useFocusAfterWaitingChange(input: {
  choosingAgain: boolean;
  focusAfterChange: RefObject<string | null>;
  granted: boolean;
  pix: PixHandoff | null;
  plan: BillingPlanView | null;
  title: RefObject<HTMLHeadingElement | null>;
  waitingShown: boolean;
}) {
  const { choosingAgain, focusAfterChange, granted, pix, plan } = input;
  const { title, waitingShown } = input;
  const heldInWaiting = useFocusHeldWhileWaiting();
  // where the move to the Pix title left the page, until the plan is read after it
  const scrollAtPixTitle = useRef<number | null>(null);
  useEffect(() => {
    const target = focusAfterChange.current;
    focusAfterChange.current = null;
    if (target === null) {
      return;
    }
    heldInWaiting.current = false;
    if (focusIsLost()) {
      focusHeading(target, { scroll: "if-hidden" });
      scrollAtPixTitle.current =
        target === PIX_TITLE_ID ? window.scrollY : null;
    }
    // the change is `pix` or `choosingAgain`; the ref only says which move it was
  }, [choosingAgain, focusAfterChange, heldInWaiting, pix]);
  // that read changes the card above the title, and a browser with no scroll anchoring lets the title slide out
  useEffect(() => {
    const left = scrollAtPixTitle.current;
    scrollAtPixTitle.current = null;
    if (
      left !== null &&
      isScrollUntouched(left) &&
      document.activeElement?.id === PIX_TITLE_ID
    ) {
      focusHeading(PIX_TITLE_ID, { scroll: "if-hidden" });
    }
  }, [plan]);
  useEffect(() => {
    if (waitingShown || !granted) {
      return;
    }
    if (heldInWaiting.current && focusIsLost()) {
      title.current?.focus({ preventScroll: true });
    }
    heldInWaiting.current = false;
  }, [granted, heldInWaiting, title, waitingShown]);
}

function SubscriptionScreen({ organizationId }: { organizationId: string }) {
  const returned = useCheckoutReturn();
  const now = useNow(60_000);
  const user = useSignedInUser();
  const payerDefaults = useMemo(
    () => ({ email: user.email ?? "", name: user.name ?? "" }),
    [user.email, user.name]
  );
  const { load, loadError, loading, plan, retry, stale } =
    usePlan(organizationId);
  const [pix, setPix] = useState<PixHandoff | null>(null);
  // a store waiting for the method may start again (abandoning spends nothing, RN:6)
  const [again, setAgain] = useState<{
    method: BillingPlanView["method"];
  } | null>(null);
  const choosingAgain = again !== null;
  const online = useConnectionReturn(() => {
    load().catch(() => undefined);
  });

  const granted = grantsPro(plan);
  useEffect(() => {
    if (returned === "concluida" || granted) {
      forgetPlanRefusals(browserKeyValues);
    }
  }, [returned, granted]);
  useEffect(() => {
    if (granted) {
      setPix(null);
      setAgain(null);
    }
  }, [granted]);

  // the owner's commands: the dialog open, and what the last one did (said until the screen is left)
  const [dialog, setDialog] = useState<CommandDialog | null>(null);
  const [outcome, setOutcome] = useState<CommandOutcome | null>(null);
  // the card's refund taken by the provider: its fact comes by webhook, and the plan is read again until it does
  const refundAwaited = awaitsRefundFact(outcome, plan);
  const waiting =
    plan !== null &&
    (waitsForProvider(plan, returned) || (pix !== null && !granted));
  const { restart, waitedOut } = useRereadWhileWaiting({
    load,
    paused: loadError !== null || !online,
    plan,
    waiting: waiting || refundAwaited,
  });
  const focusAfterChange = useRef<string | null>(null);
  const afterPix = useCallback(
    (handoff: PixHandoff) => {
      focusAfterChange.current = PIX_TITLE_ID;
      setPix(handoff);
      setAgain(null);
      restart();
      load().catch(() => undefined);
    },
    [load, restart]
  );
  const { clearRefusal, pending, refusal, start } = useCheckout({
    afterPix,
    online,
    organizationId,
  });
  const reread = useCallback(() => {
    restart();
    clearRefusal();
    load().catch(() => undefined);
  }, [clearRefusal, load, restart]);
  const retryFocus = useFocusTitleWhenGone<HTMLHeadingElement>(
    loadError?.retry === true
  );
  const retryRead = useCallback(() => {
    restart();
    clearRefusal();
    retry();
  }, [clearRefusal, restart, retry]);
  const chooseAgain = useCallback((method: BillingPlanView["method"]) => {
    focusAfterChange.current = OFFER_TITLE_ID;
    setPix(null);
    setAgain({ method });
  }, []);

  const { choosing, confirming, showOffer, unconfirmed, waitingShown } =
    screenParts({
      choosingAgain,
      pix,
      plan,
      returned,
      waitedOut,
      waiting,
    });
  useFocusAfterWaitingChange({
    focusAfterChange,
    granted,
    pix,
    choosingAgain,
    plan,
    title: retryFocus.title,
    waitingShown,
  });
  useRereadAtRefundEnd(plan, load);
  // the payer's fields are a form while they show: offline, the notice says what was typed stays
  useConnectionNoticeForm(showOffer && !stale);
  return (
    <div className="grid gap-4">
      <Title titleRef={retryFocus.title} />
      {/* offline the shell's notice is the whole screen: never a plan of before (AS-8); hidden, not taken away, so
          what was typed in the offer stays */}
      <div className="grid gap-4" hidden={!online}>
        {loadError ? (
          <PlanLoadError
            busy={loading}
            onBlur={retryFocus.onBlur}
            onFocus={retryFocus.onFocus}
            onRetry={retryRead}
            refusal={loadError}
          />
        ) : null}
        {loading && plan === null && loadError === null ? (
          <PlanLoading />
        ) : null}
        <AbandonedNotice plan={plan} returned={returned} />
        {confirming ? (
          <CardConfirming onReread={reread} waitedOut={waitedOut} />
        ) : null}
        {plan ? (
          <PlanCard
            headline={planHeadline(plan, now)}
            pendingAction={<RefundRetry onDialog={setDialog} plan={plan} />}
            refundAwaited={refundAwaited}
            plan={plan}
          >
            <WaitingPart
              method={plan.method}
              onChooseAgain={chooseAgain}
              onReread={reread}
              pix={pix}
              waitedOut={waitedOut}
              waitingForMethod={
                plan.state === "trial_setup" && !choosing && !confirming
              }
            />
            <PlanActions
              dialog={dialog}
              onDialog={setDialog}
              onOutcome={setOutcome}
              onReread={reread}
              organizationId={organizationId}
              outcome={outcome}
              plan={plan}
              title={retryFocus.title}
            />
            {showOffer && !choosing ? <ProTeaser plan={plan} /> : null}
          </PlanCard>
        ) : null}
        {unconfirmed ? (
          <ResultAlert tone="warning">{UNCONFIRMED_RETURN_TEXT}</ResultAlert>
        ) : null}
        {showOffer && plan ? (
          <OfferCard
            initialMethod={again?.method ?? null}
            now={now}
            onReread={reread}
            onStart={start}
            online={online}
            organizationId={organizationId}
            payerDefaults={payerDefaults}
            pending={pending}
            plan={plan}
            onEdit={clearRefusal}
            refusal={refusal}
          />
        ) : null}
        {plan ? <SubscriptionFooter plan={plan} /> : null}
      </div>
    </div>
  );
}

function AbandonedNotice({
  plan,
  returned,
}: {
  plan: BillingPlanView | null;
  returned: CheckoutReturn | null;
}) {
  const text = plan === null ? null : abandonedCheckoutText(returned, plan);
  return text ? (
    <Alert>
      <AlertDescription>{text}</AlertDescription>
    </Alert>
  ) : null;
}

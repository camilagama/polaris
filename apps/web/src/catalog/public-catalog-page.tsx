import type {
  ProductReadModel,
  PublicCatalogSetupReadModel,
} from "@polaris/contracts";
import TriangleAlertIcon from "lucide-react/dist/esm/icons/triangle-alert";
import {
  type Dispatch,
  type FormEvent,
  type SetStateAction,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Alert, AlertDescription, AlertTitle } from "@/ui/alert";
import { Block, BlockHeader, BlockPanel } from "@/ui/block";
import { HelpTip } from "@/ui/help-tip";
import { FieldSeparator } from "@/ui/field";
import { ReadErrorNotice } from "@/ui/read-error-notice";
import {
  FieldSkeleton,
  GroupLegendSkeleton,
  LineSkeleton,
  RowSkeleton,
  Skeleton,
  SwitchSkeleton,
} from "@/ui/skeleton";
import { useConnectionNoticeForm } from "../app-shell/connection-required-notice";
import { ScreenTitle } from "../app-shell/screen-title";
import { useConnectionReturn, workerAnswers } from "../lib/browser-connection";
import { canManageBilling } from "../lib/billing-access";
import { useCurrentOrganization } from "../lib/current-organization";
import { orpcClient } from "../lib/orpc";
import { readWithRetry } from "../lib/read-with-retry";
import { CHANGE_OUTCOME_UNKNOWN, isConnectionFailure } from "../lib/rpc-error";
import { useHoldSwap } from "../lib/unsent-work";
import { useFocusTitleWhenGone } from "../lib/use-focus-title-when-gone";
import { LimitHelp, useLimitHelp } from "../subscription/limit-help";
import {
  controlPressed,
  restoreCommandFocus,
} from "./public-catalog-command-focus";
import {
  isProductUnavailableRefusal,
  type ProfileFieldError,
  profileFieldError,
  publicCatalogErrorMessage,
} from "./public-catalog-errors";
import {
  blankProfileDraft,
  countShown,
  draftFromProfile,
  formFromProfile,
  formOverReread,
  hasProfileChanges,
  inBatches,
  type PublicProfileDraft,
  profileDraftProblem,
  profileRequest,
  type TypedOver,
  visibilityOf,
} from "./public-catalog-model";
import {
  PLAN_NOTICE_ID,
  ProductsCard,
  ProfileForm,
  SwitchCard,
} from "./public-catalog-panels";
import { useProductsWithStock } from "./use-products-with-stock";

interface LoadedState {
  products: ProductReadModel[];
  setup: PublicCatalogSetupReadModel;
}

type Action = Parameters<typeof publicCatalogErrorMessage>[1];

/** What a command said, and the command it came from: it shows next to that command's button (U-49). */
interface Feedback {
  error: string | null;
  notice: string | null;
  /** `load` is the page itself: its message stays at the top. */
  where: Action;
}

/**
 * The three blocks in the order they are read and tabbed: the profile, the switch, the products. One column up to 56 rem
 * (896 px); from there two columns, the products full width below: the shell takes 16 rem for its sidebar, and the left
 * column (the profile) only holds a "Nome público" field of 240 px or more once the window is that wide, since the right
 * column keeps 18 rem. From 1280 px (80 rem) the profile (tall) stands on the left and the switch and the
 * products share the right column, so the short block does not leave a hole beside the tall one. The second row takes
 * what is left (`1fr`), or the height of the profile would be shared between the rows and open a gap under the switch.
 */
const LAYOUT_CLASS =
  "grid items-start gap-4 min-[56rem]:grid-cols-[minmax(0,1.1fr)_minmax(18rem,0.9fr)] min-[80rem]:grid-rows-[auto_1fr]";
const PROFILE_CELL_CLASS =
  "min-w-0 min-[80rem]:col-start-1 min-[80rem]:row-span-2 min-[80rem]:row-start-1";
const SWITCH_CELL_CLASS =
  "min-w-0 min-[80rem]:col-start-2 min-[80rem]:row-start-1";
const PRODUCTS_CELL_CLASS =
  "min-w-0 min-[56rem]:col-span-2 min-[80rem]:col-span-1 min-[80rem]:col-start-2 min-[80rem]:row-start-2";

const NO_FEEDBACK = { error: null, notice: null } as const;
const FIELD_PROBLEM_SUMMARY =
  "O perfil não foi salvo. Corrija o campo indicado acima.";
const INPUT_OF_FIELD = {
  description: "public-description",
  instagram: "public-instagram",
  publicName: "public-name",
  slug: "public-slug",
  whatsapp: "public-whatsapp",
} as const;

/**
 * One product row as tall as the real one with its name and support line: 64 px (65 with the 1 px rule between rows),
 * here 14 px of air above and below the 36 px ghost.
 */
function ProductRowShape() {
  return (
    <div className="flex items-center gap-3 border-border border-t py-3.5 first:border-t-0">
      <div className="min-w-0 flex-1">
        <RowSkeleton />
      </div>
      <SwitchSkeleton />
    </div>
  );
}

/**
 * The three blocks of the page in the layout they take once read, drawn while the first read runs; the screen reader hears only the status.
 * The profile follows the form in its order (the support text, "Como a loja aparece", the fields with their help, the rule,
 * "Contato", the save button with the line that says nothing changed); "Catálogo" keeps the lowest state (no profile saved
 * yet) and the other states only grow it; "Produtos" draws the buttons of its header (with the room of its (i), so the row wraps where the real one does) and three rows.
 */
function CatalogSkeleton() {
  return (
    <div aria-hidden="true" className={LAYOUT_CLASS} data-catalog-skeleton="">
      <Block
        aria-labelledby="catalog-skeleton-profile"
        className={PROFILE_CELL_CLASS}
      >
        <BlockHeader id="catalog-skeleton-profile" title="Perfil público" />
        <BlockPanel>
          <div className="grid gap-4">
            <div>
              <LineSkeleton width="two-thirds" />
              <LineSkeleton />
            </div>
            <div>
              <GroupLegendSkeleton />
              <div className="grid gap-4">
                <FieldSkeleton />
                <FieldSkeleton hint />
                <FieldSkeleton hint tall />
              </div>
            </div>
            <FieldSeparator />
            <div>
              <GroupLegendSkeleton />
              <div className="grid gap-4">
                <FieldSkeleton />
                <FieldSkeleton />
              </div>
            </div>
            <div className="grid gap-2 md:flex md:items-center md:gap-3">
              <Skeleton className="h-9 touch:h-11 w-32" />
              <LineSkeleton />
            </div>
          </div>
        </BlockPanel>
      </Block>
      <Block
        aria-labelledby="catalog-skeleton-switch"
        className={SWITCH_CELL_CLASS}
      >
        <BlockHeader id="catalog-skeleton-switch" title="Catálogo" />
        <BlockPanel>
          <div className="grid gap-(--card-spacing)">
            <Skeleton className="h-5 w-3/4" />
            <LineSkeleton />
          </div>
        </BlockPanel>
      </Block>
      <Block
        aria-labelledby="catalog-skeleton-products"
        className={PRODUCTS_CELL_CLASS}
      >
        <BlockHeader
          action={<Skeleton className="h-ctl-sm w-56" />}
          className="gap-y-5"
          id="catalog-skeleton-products"
          title={
            <>
              Produtos
              <span aria-hidden="true" className="ml-7" />
            </>
          }
        />
        <BlockPanel>
          <div className="grid gap-(--card-spacing)">
            <LineSkeleton width="two-thirds" />
            <Skeleton className="h-ctl-md touch:h-11 w-full rounded-md" />
            <div>
              <ProductRowShape />
              <ProductRowShape />
              <ProductRowShape />
            </div>
          </div>
        </BlockPanel>
      </Block>
    </div>
  );
}

/** The feedback of one command, or nothing when the last message came from another. */
function feedbackOf(feedback: Feedback | null, where: Action) {
  return feedback?.where === where ? feedback : NO_FEEDBACK;
}

/** The feedback of a refused command, or none when its text waits for the read of the list. */
function describeRefusal(
  error: unknown,
  action: Action
): { feedback: Feedback | null; problem: ProfileFieldError | null } {
  const problem = action === "profile" ? profileFieldError(error) : null;
  if (problem) {
    // under its field, with the summary beside the button; what was typed stays as it is
    return {
      feedback: { error: FIELD_PROBLEM_SUMMARY, notice: null, where: action },
      problem,
    };
  }
  if (isProductUnavailableRefusal(error)) {
    return { feedback: null, problem: null };
  }
  return {
    feedback: {
      error: publicCatalogErrorMessage(error, action),
      notice: null,
      where: action,
    },
    problem: null,
  };
}

/** "The list was updated" only after it was read; a read that failed for another reason keeps its own load notice; a later command keeps the feedback it set. */
function showUnavailable(
  setFeedback: Dispatch<SetStateAction<Feedback | null>>,
  error: unknown,
  action: Action,
  read: boolean,
  superseded: boolean
) {
  if (superseded) {
    return;
  }
  setFeedback((current) =>
    current?.where === "load" && !read
      ? current
      : {
          error: publicCatalogErrorMessage(error, action, read),
          notice: null,
          where: action,
        }
  );
}

async function showLoadFailure(
  loadError: unknown,
  isCurrent: () => boolean,
  setStale: Dispatch<SetStateAction<boolean>>,
  setFeedback: Dispatch<SetStateAction<Feedback | null>>
) {
  if (isConnectionFailure(loadError) && !(await workerAnswers())) {
    if (isCurrent()) {
      setStale(true); // the connection notice says it; the page loads by itself on the return
    }
  } else if (isCurrent()) {
    setFeedback({
      error: publicCatalogErrorMessage(loadError, "load"),
      notice: null,
      where: "load",
    });
  }
}

export function PublicCatalogPage() {
  const { billingSelfService, organization, organizationId } =
    useCurrentOrganization();
  const [loaded, setLoaded] = useState<LoadedState | null>(null);
  const [{ draft, slugEdited }, setForm] = useState(() =>
    formFromProfile(null)
  );
  const typedOver = useRef<TypedOver>({
    atTap: false,
    draft: blankProfileDraft,
  });
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  // showing or hiding a product does not move the version of the profile
  const [onlyProducts, setOnlyProducts] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [problem, setProblem] = useState<ProfileFieldError | null>(null);
  // read again when the connection returns: the page that did not load, or what a cut command changed
  const [stale, setStale] = useState(false);
  // the last read did not answer: what is on the screen may no longer be what the server holds
  const [readFailed, setReadFailed] = useState(false);
  // the command still holding its text for the read: a command that began after it owns the feedback
  const lastRun = useRef(0);
  // the focus goes back once the controls are enabled again, which is a commit after the command, not a timer
  const restoreRequest = useRef<{ pressed: HTMLElement | null } | null>(null);
  const [restoreTick, setRestoreTick] = useState(0);
  useHoldSwap(
    loaded !== null && hasProfileChanges(draft, loaded.setup.profile)
  );
  // offline the notice says the typed text stays only when there is a form (it shows once the page loaded)
  useConnectionNoticeForm(loaded !== null);

  const mounted = useRef<boolean>(true);
  const readSequence = useRef(0);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  /**
   * Every read of the page takes a number: only the newest writes the data, the error and the loading flag, and one
   * overtaken (or left behind by the screen) is cancelled and stops trying. It resolves to true only when the read
   * that answers for the screen concluded; an overtaken one did not.
   */
  const load = useCallback(
    async (keepDraft: boolean): Promise<boolean> => {
      readSequence.current += 1;
      const token = readSequence.current;
      const isCurrent = () => mounted.current && readSequence.current === token;
      setLoading(true);
      try {
        const [setup, products] = await Promise.all([
          readWithRetry(
            (signal) =>
              orpcClient.publicCatalog.setup({ organizationId }, { signal }),
            { isCurrent }
          ),
          readWithRetry(
            (signal) =>
              orpcClient.product.list(
                { organizationId, status: "active", withVariants: true },
                { signal }
              ),
            { isCurrent }
          ),
        ]);
        if (!isCurrent()) {
          return false;
        }
        // the version and the fields change together: a new version never goes out with an old value nobody typed
        const over = typedOver.current;
        typedOver.current = {
          atTap: false,
          draft: draftFromProfile(setup.profile),
        };
        setLoaded({ products: products.products, setup });
        setForm((form) =>
          keepDraft
            ? formOverReread(form, over, setup.profile)
            : formFromProfile(setup.profile)
        );
        setStale(false);
        setReadFailed(false);
        return true;
      } catch (loadError) {
        if (isCurrent()) {
          setReadFailed(true);
          await showLoadFailure(loadError, isCurrent, setStale, setFeedback);
        }
        return false;
      } finally {
        if (isCurrent()) {
          setLoading(false);
        }
      }
    },
    [organizationId]
  );

  useEffect(() => {
    load(false).catch(() => undefined);
  }, [load]);

  const hasLoaded = loaded !== null;
  const unread = !hasLoaded && feedback?.where === "load";
  const online = useConnectionReturn(() => {
    if (stale || unread) {
      if (!hasLoaded) {
        setFeedback(null); // the error of the read before gives its place to the skeleton
      }
      // what was typed before the cut stays
      load(hasLoaded).catch(() => undefined);
    }
  });

  // the field with the error gets the focus once the form is enabled again (a disabled input takes no focus)
  useEffect(() => {
    if (problem && !pending) {
      document.getElementById(INPUT_OF_FIELD[problem.field])?.focus();
    }
  }, [problem, pending]);

  const loadFailure =
    feedback?.where === "load" ? (feedback.error ?? null) : null;
  const retryFocus = useFocusTitleWhenGone<HTMLHeadingElement>(
    loadFailure !== null
  );
  const titleRef = retryFocus.title;

  /** Runs a command, then reloads so the screen shows what the server holds. */
  const execute = useCallback(
    async (
      action: Action,
      command: () => Promise<unknown>,
      success: string,
      thisRun: number
    ) => {
      setPending(true);
      setOnlyProducts(action === "products");
      setFeedback(null);
      setProblem(null);
      let unavailable: unknown = null;
      try {
        await command();
        setFeedback({ error: null, notice: success, where: action });
      } catch (commandError) {
        if (isConnectionFailure(commandError)) {
          setFeedback({
            error: CHANGE_OUTCOME_UNKNOWN,
            notice: null,
            where: action,
          });
          if (!(await workerAnswers())) {
            setStale(true);
            setOnlyProducts(false);
            return;
          }
          // an isolated cut (the Worker still answers): the page is read again below, the change never sent again
        } else {
          const refusal = describeRefusal(commandError, action);
          setProblem(refusal.problem);
          if (refusal.feedback) {
            setFeedback(refusal.feedback);
          } else {
            unavailable = commandError; // its text depends on the read below
          }
        }
      } finally {
        setPending(false);
      }
      // no command takes a typed field back to what the server holds: only the untouched ones follow it
      const read = await load(true).catch(() => false);
      setOnlyProducts(false);
      if (unavailable) {
        showUnavailable(
          setFeedback,
          unavailable,
          action,
          read,
          lastRun.current !== thisRun
        );
      }
    },
    [load]
  );

  const run = useCallback(
    async (
      action: Action,
      command: () => Promise<unknown>,
      success: string
    ) => {
      if (!online) {
        return; // nothing leaves offline; the button says why
      }
      lastRun.current += 1;
      const thisRun = lastRun.current;
      const pressed = controlPressed();
      await execute(action, command, success, thisRun);
      if (lastRun.current === thisRun) {
        // a command that began meanwhile asks for its own restore
        restoreRequest.current = { pressed };
        setRestoreTick((tick) => tick + 1);
      }
    },
    [execute, online]
  );

  // until the page is read again the controls still show (and send the version of) the state before the command
  const settling = pending || loading;
  useEffect(() => {
    if (settling || !restoreRequest.current) {
      return;
    }
    const { pressed } = restoreRequest.current;
    restoreRequest.current = null;
    restoreCommandFocus(pressed, titleRef.current);
  }, [restoreTick, settling, titleRef]);
  // asked only once the products are on the screen, which never waits for it
  const withStock = useProductsWithStock(organizationId, loaded, loading);
  const setup = loaded?.setup ?? null;
  const profile = setup?.profile ?? null;
  const planBlocks = setup !== null && !setup.enabled;
  // the plan does not include the catalog (L4 of the corte 1.6): the notice gains the way to the Pro
  const {
    help: limitHelp,
    pending: limitHelpPending,
    show: showLimitHelp,
  } = useLimitHelp();
  // before the paint: the notice comes with the place of its help already kept (`LimitHelp`)
  useLayoutEffect(() => {
    if (planBlocks) {
      showLimitHelp("catalog");
    }
  }, [planBlocks, showLimitHelp]);
  const shown = useMemo(
    () => new Set(setup?.publishedProductIds ?? []),
    [setup]
  );
  const visibility = visibilityOf({
    enabled: setup?.enabled ?? false,
    profile,
  });
  const changed = hasProfileChanges(draft, profile);
  const activeProducts =
    loaded && !(stale || readFailed)
      ? {
          shown: countShown(loaded.products, shown),
          total: loaded.products.length,
        }
      : undefined;

  const handleSlugEdited = useCallback(
    () => setForm((form) => ({ ...form, slugEdited: true })),
    []
  );
  const handleDraftChange = useCallback((next: PublicProfileDraft) => {
    setForm((form) => ({ ...form, draft: next }));
    setProblem(null);
    // what was said about the last save is old news once a field changes (U-56)
    setFeedback((current) => (current?.where === "profile" ? null : current));
  }, []);

  const saveProfile = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      // the same check the server runs, before the trip: the address is refused under its own field
      const refused = profileDraftProblem(draft);
      if (refused) {
        lastRun.current += 1;
        setProblem(refused);
        setFeedback({
          error: FIELD_PROBLEM_SUMMARY,
          notice: null,
          where: "profile",
        });
        return;
      }
      run(
        "profile",
        async () => {
          await orpcClient.publicCatalog.saveProfile({
            organizationId,
            ...profileRequest(draft, profile?.version),
          });
          // kept until a read lands, so a later one holds the same rule if the read below fails
          typedOver.current = { atTap: true, draft };
        },
        "Perfil salvo."
      ).catch(() => undefined);
    },
    [draft, organizationId, profile?.version, run]
  );

  const toggleCatalog = useCallback(() => {
    if (!profile) {
      return;
    }
    const publish = !profile.published;
    run(
      "switch",
      async () => {
        await orpcClient.publicCatalog.setPublished({
          expectedVersion: profile.version,
          organizationId,
          published: publish,
        });
        typedOver.current = { atTap: true, draft };
      },
      publish ? "Catálogo ligado." : "Catálogo desligado."
    ).catch(() => undefined);
  }, [draft, organizationId, profile, run]);

  const changeProducts = useCallback(
    (ids: string[], show: boolean) => {
      if (ids.length === 0) {
        return;
      }
      const apply = show
        ? orpcClient.publicCatalog.publishProducts
        : orpcClient.publicCatalog.unpublishProducts;
      run(
        "products",
        async () => {
          for (const batch of inBatches(ids)) {
            // biome-ignore lint/performance/noAwaitInLoops: batches are applied one after the other
            await apply({ organizationId, productIds: batch });
          }
        },
        show ? "Produtos no catálogo." : "Produtos fora do catálogo."
      ).catch(() => undefined);
    },
    [organizationId, run]
  );

  const handleRetry = useCallback(() => {
    setFeedback(null);
    load(hasLoaded).catch(() => undefined);
  }, [hasLoaded, load]);

  return (
    <div className="grid gap-4">
      <ScreenTitle
        ref={retryFocus.title}
        tabIndex={-1}
        help={
          <HelpTip about="Catálogo público">
            Mostre produtos a quem não tem conta, num endereço só seu. Aparecem
            nome, descrição, fotos e preço de tabela do que você escolher.
          </HelpTip>
        }
      >
        Catálogo público
      </ScreenTitle>
      {loadFailure ? (
        <ReadErrorNotice
          message={loadFailure}
          onBlur={retryFocus.onBlur}
          onFocus={retryFocus.onFocus}
          onRetry={handleRetry}
        />
      ) : null}
      {loading && !loaded && online ? (
        <>
          <p className="sr-only" role="status">
            Carregando…
          </p>
          <CatalogSkeleton />
        </>
      ) : null}
      {planBlocks ? (
        <Alert id={PLAN_NOTICE_ID} variant="warning">
          <TriangleAlertIcon aria-hidden="true" />
          <AlertTitle>Plano sem catálogo público.</AlertTitle>
          <AlertDescription>
            O catálogo público faz parte do plano Pro. Você pode ver o que já
            está guardado, mas só poderá salvar o perfil e escolher produtos
            quando o plano incluir.
            <LimitHelp help={limitHelp} pending={limitHelpPending} />
          </AlertDescription>
        </Alert>
      ) : null}
      {loaded && setup ? (
        <div className={LAYOUT_CLASS}>
          <div className={PROFILE_CELL_CLASS}>
            <ProfileForm
              changed={changed}
              disabled={planBlocks}
              draft={draft}
              feedback={feedbackOf(feedback, "profile")}
              hasProfile={setup.profile !== null}
              onChange={handleDraftChange}
              online={online}
              onSlugEdited={handleSlugEdited}
              onSubmit={saveProfile}
              pending={pending}
              problem={problem}
              savedSlug={profile?.slug}
              settling={settling && !onlyProducts}
              slugEdited={slugEdited}
            />
          </div>
          <div className={SWITCH_CELL_CLASS}>
            <SwitchCard
              activeProducts={activeProducts}
              canOpenSubscription={canManageBilling(
                billingSelfService,
                organization.role
              )}
              changed={changed}
              feedback={feedbackOf(feedback, "switch")}
              online={online}
              onToggle={toggleCatalog}
              pending={settling}
              planBlocks={planBlocks}
              profile={profile}
              publicOrigin={setup.publicOrigin}
              visibility={visibility}
            />
          </div>
          <div className={PRODUCTS_CELL_CLASS}>
            <ProductsCard
              feedback={feedbackOf(feedback, "products")}
              onChange={changeProducts}
              online={online}
              pending={settling}
              planBlocks={planBlocks}
              products={loaded.products}
              shown={shown}
              withStock={withStock}
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}

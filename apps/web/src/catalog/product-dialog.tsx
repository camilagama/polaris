import type { CategoryReadModel, ProductReadModel } from "@polaris/contracts";
import CircleAlertIcon from "lucide-react/dist/esm/icons/circle-alert";
import {
  type FormEvent,
  type ReactNode,
  type Ref,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { formatInstantDay } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Button } from "@/ui/button";
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/ui/dialog";
import { FORM_ELEMENT_CLASS, FORM_NOTICE_CLASS } from "@/ui/dialog-layout";
import { LinkButton } from "@/ui/link-button";
import { ResultNotice } from "@/ui/result-notice";
import { SectionTabContent, SectionTabs } from "@/ui/section-tabs";
import { SUPPORT_CLASS } from "@/ui/title-class";
import { useGuardedDialog } from "@/ui/use-guarded-dialog";
import { useLeavingClick } from "@/ui/use-leaving-click";
import { navigateInApp } from "../app-shell/address";
import { OfflineNotice } from "../app-shell/offline-notice";
import { useConnectionOnline } from "../lib/browser-connection";
import { focusIsLost, focusLater } from "../lib/focus";
import { leaveForReturn } from "../lib/kept-for-return";
import { useListLeave } from "../lib/list-return-leave";
import { SAVE_CHANGES_TEXT, SAVING_TEXT } from "../lib/save-text";
import { UnsentWorkScope, useUnsentWorkScope } from "../lib/unsent-work";
import {
  isProductDraftChanged,
  PRODUCT_FORM_ID,
  type ProductDraft,
  ProductForm,
  productDraftOf,
  productFormHasErrors,
} from "./product-form";
import { useHasKeptFields } from "./kept-variant-fields";
import { ProductMediaPanel } from "./product-media-panel";
import { PRODUCT_OFFLINE_REASON_ID } from "./product-variant-parts";
import type { VariantConfigurationDraft } from "./product-variants-model";
import { ProductVariantsPanel } from "./product-variants-panel";

/** The three tabs of a product that exists; a new one has only its data (the product in one step, AC-24). */
export type ProductTab = "dados" | "imagens" | "variantes";

/** A tab holding work that was not sent, and the buttons that send it (as their labels read). */
export interface UnsentTab {
  saves: readonly string[];
  tab: ProductTab;
}

type TabUnsentReport = (
  tab: ProductTab,
  unsent: boolean,
  saves: readonly string[]
) => void;

const TAB_LABELS: Record<ProductTab, string> = {
  dados: "Dados",
  imagens: "Imagens",
  variantes: "Variantes",
};

interface ProductDialogProps {
  categories: CategoryReadModel[];
  /** Counts the refusals of the chosen category: the data open "Mais detalhes" with the focus on the category. */
  categoryRefusal: number;
  draft: ProductDraft;
  /** What the last action said: the dialog covers the top of the screen, so it is said here while it is open. */
  error: string | null;
  /** What follows the error (the way to the Pro after the plan's limit). */
  errorExtra?: ReactNode;
  /** The alert at the top of the body: what an action says while the dialog is open, and where a send of the dialog takes the focus. */
  feedbackRef: Ref<HTMLDivElement>;
  /** Where the focus goes when the dialog closes: the notice, or the control that opened it. */
  finalFocus: () => HTMLElement | boolean;
  /** The list price of the first variant takes the focus once the variants are read ("Alterar preço"). */
  focusPrice?: boolean | undefined;
  /** The variant whose SKU field takes the focus once the variants are read (the address named it). */
  focusVariantId: string | null;
  isOffline: boolean;
  isPending: boolean;
  notice: string | null;
  /** "Cancelar": the dialog closes and the typed data is thrown away. */
  onCancel: () => void;
  onChange: (field: keyof ProductDraft, value: string) => void;
  /** The dialog has finished closing: the draft can be emptied without the form changing under the fade. */
  onClosed: () => void;
  /** Esc, "Fechar" and the step back of the phone: the dialog closes and the typed data is kept for the next opening. */
  onDismiss: () => void;
  onProductUpdated: (product: ProductReadModel) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onTabChange: (tab: ProductTab) => void;
  /** The tabs other than "Dados" that hold work not saved yet (a save of the data must not close over it). */
  onUnsentTabsChange: (tabs: UnsentTab[]) => void;
  /** Each change of what is typed in the configuration of the variants, kept by the page as the data are. */
  onVariantsDraftChange: (
    productId: string,
    draft: VariantConfigurationDraft | null
  ) => void;
  open: boolean;
  organizationId: string;
  /** The product being changed; `null` is a new product. */
  product: ProductReadModel | null;
  /** The Estoque with this product shown; null for who cannot read stock, and for a product that does not exist yet. */
  stockHref: string | null;
  tab: ProductTab;
  /** The configuration of the variants typed for this product and kept by Esc, × or the step back. */
  variantsDraft: VariantConfigurationDraft | null;
}

interface TabLabelProps {
  invalid: boolean;
  label: string;
}

/** The name of a tab, with the mark of an error in it (an icon, and the words for a screen reader). */
export function TabLabel({ invalid, label }: TabLabelProps) {
  return (
    <>
      {label}
      {invalid ? (
        <>
          <CircleAlertIcon aria-hidden="true" className="text-destructive" />
          <span className="sr-only"> (com erro)</span>
        </>
      ) : null}
    </>
  );
}

/**
 * Reports to its scope's owner whether the forms of one tab hold unsent work; the page-wide sign is unchanged.
 */
function TabScope({
  children,
  onUnsent,
  tab,
}: {
  children: ReactNode;
  onUnsent: TabUnsentReport;
  tab: ProductTab;
}) {
  const [report, unsent, saves] = useUnsentWorkScope();
  useEffect(() => {
    onUnsent(tab, unsent, saves);
  }, [onUnsent, tab, unsent, saves]);
  return <UnsentWorkScope value={report}>{children}</UnsentWorkScope>;
}

/** Without a connection the strip at the top of the body says it: the line under the title does not repeat it. */
export function dialogTexts(
  product: ProductReadModel | null,
  isPending: boolean
): { description: string; submitLabel: string } {
  const editing = product !== null;
  let submitLabel = editing ? SAVE_CHANGES_TEXT : "Cadastrar produto";
  if (isPending) {
    submitLabel = SAVING_TEXT;
  }
  const description = product
    ? `Produto · atualizado em\u00a0${formatInstantDay(product.updatedAt)}`
    : "Já pode cadastrar com estoque.";
  return { description, submitLabel };
}

interface ProductTabsProps {
  dataInvalid: boolean;
  focusPrice: boolean | undefined;
  focusVariantId: string | null;
  /** The form of the data, drawn in the first tab. */
  form: ReactNode;
  onProductUpdated: (product: ProductReadModel) => void;
  onTabChange: (tab: ProductTab) => void;
  onUnsent: TabUnsentReport;
  onVariantsDraftChange: (
    productId: string,
    draft: VariantConfigurationDraft | null
  ) => void;
  organizationId: string;
  product: ProductReadModel;
  tab: ProductTab;
  variantsDraft: VariantConfigurationDraft | null;
}

/** The tabs of a product that exists; an archived one has no images (as its menu). */
function ProductTabs({
  dataInvalid,
  focusPrice,
  focusVariantId,
  form,
  onProductUpdated,
  onTabChange,
  onUnsent,
  onVariantsDraftChange,
  organizationId,
  product,
  tab,
  variantsDraft,
}: ProductTabsProps) {
  // a tab is drawn the first time it opens (its reads start then) and stays, hidden, so what was typed in it is kept.
  // The variants are also drawn when something typed in them was kept: a save of the data must not close over it
  const hasKeptFields = useHasKeptFields();
  const [seen, setSeen] = useState<ReadonlySet<ProductTab>>(
    () =>
      new Set<ProductTab>(
        hasKeptFields || variantsDraft !== null ? [tab, "variantes"] : [tab]
      )
  );
  useEffect(() => {
    setSeen((current) =>
      current.has(tab) ? current : new Set([...current, tab])
    );
  }, [tab]);
  const handleTab = useCallback(
    (value: unknown) => onTabChange(value as ProductTab),
    [onTabChange]
  );
  const tabs: ProductTab[] =
    product.status === "active"
      ? ["dados", "variantes", "imagens"]
      : ["dados", "variantes"];
  return (
    <SectionTabs
      className="min-w-0 gap-4"
      label="Partes do produto"
      onValueChange={handleTab}
      surface="popover"
      tabs={tabs.map((value) => ({
        label: (
          <TabLabel
            invalid={value === "dados" && dataInvalid}
            label={TAB_LABELS[value]}
          />
        ),
        value,
      }))}
      value={tab}
    >
      {/* the data is always in the page: a change not sent is saved by the footer's button from any tab */}
      <SectionTabContent keepMounted value="dados">
        {form}
      </SectionTabContent>
      <SectionTabContent keepMounted value="variantes">
        {seen.has("variantes") ? (
          <TabScope onUnsent={onUnsent} tab="variantes">
            <ProductVariantsPanel
              configurationDraft={variantsDraft}
              focusPrice={focusPrice}
              focusVariantId={focusVariantId}
              onConfigurationDraftChange={onVariantsDraftChange}
              onProductUpdated={onProductUpdated}
              organizationId={organizationId}
              product={product}
            />
          </TabScope>
        ) : null}
      </SectionTabContent>
      {tabs.includes("imagens") ? (
        <SectionTabContent keepMounted value="imagens">
          {seen.has("imagens") ? (
            <TabScope onUnsent={onUnsent} tab="imagens">
              <ProductMediaPanel
                organizationId={organizationId}
                product={product}
              />
            </TabScope>
          ) : null}
        </SectionTabContent>
      ) : null}
    </SectionTabs>
  );
}

type BodyProps = Omit<
  ProductDialogProps,
  "finalFocus" | "onClosed" | "onDismiss" | "open"
> & {
  /** What the dialog does before "Ver estoque" leaves the screen: it closes and keeps what was typed, as Esc does. */
  onLeave: () => void;
};

/**
 * A button of the footer that leaves the page with the focus in it hands the focus to the tab on screen. It runs
 * before the page's own effects, so a save that sends the focus to the alert still wins.
 */
function useFocusKeptOnSwap(
  closeOnly: boolean,
  bodyRef: RefObject<HTMLDivElement | null>
): void {
  const before = useRef(closeOnly);
  useLayoutEffect(() => {
    if (before.current === closeOnly) {
      return;
    }
    before.current = closeOnly;
    if (focusIsLost()) {
      bodyRef.current
        ?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')
        ?.focus();
    }
  }, [bodyRef, closeOnly]);
}

/**
 * What the open dialog holds: its own state (the errors shown, the tabs seen) starts again at each opening, because
 * the popup leaves the page when the dialog closes.
 */
function ProductDialogBody({
  categories,
  categoryRefusal,
  draft,
  error,
  errorExtra,
  feedbackRef,
  focusPrice,
  focusVariantId,
  isOffline,
  isPending,
  notice,
  onCancel,
  onChange,
  onLeave,
  onProductUpdated,
  onSubmit,
  onTabChange,
  onUnsentTabsChange,
  onVariantsDraftChange,
  organizationId,
  product,
  stockHref,
  tab,
  variantsDraft,
}: BodyProps) {
  const editing = product !== null;
  const [showRequired, setShowRequired] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  const dataInvalid = showRequired && productFormHasErrors(draft, editing);
  // `isOffline` is told only with a copy on the device; the connection of the tab is known without one
  const online = useConnectionOnline();
  const offlineEdit = editing && (isOffline || !online);
  // the other tabs save by their own buttons: with nothing of the data to send, the footer only closes
  const closeOnly =
    product !== null &&
    tab !== "dados" &&
    !isProductDraftChanged(draft, productDraftOf(product));
  useFocusKeptOnSwap(closeOnly, bodyRef);
  // the line over the footer; Variantes keeps it with a footer that only closes
  const offlineReason = offlineEdit && (!closeOnly || tab === "variantes");

  const unsentTabs = useRef(new Map<ProductTab, readonly string[]>());
  const handleUnsent = useCallback<TabUnsentReport>(
    (which, unsent, saves) => {
      const before = unsentTabs.current.get(which);
      if (unsent ? before?.join("\n") === saves.join("\n") : !before) {
        return;
      }
      if (unsent) {
        unsentTabs.current.set(which, saves);
      } else {
        unsentTabs.current.delete(which);
      }
      onUnsentTabsChange(
        [...unsentTabs.current].map(([entryTab, labels]) => ({
          saves: labels,
          tab: entryTab,
        }))
      );
    },
    [onUnsentTabsChange]
  );
  // closing takes the tabs (and their work) away
  useEffect(() => () => onUnsentTabsChange([]), [onUnsentTabsChange]);

  const handleSubmit = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      // the button says why it is off (the line above the footer); Enter in a field sends nothing either
      if (offlineEdit) {
        return;
      }
      if (productFormHasErrors(draft, editing)) {
        setShowRequired(true);
        // the error may be in the data while another tab is on screen: that tab opens, marked, and the first field
        // with an error takes the focus (the errors are drawn by the render that follows)
        onTabChange("dados");
        focusLater(() =>
          bodyRef.current
            ?.querySelector<HTMLElement>('[aria-invalid="true"]')
            ?.focus()
        );
        return;
      }
      onSubmit(event);
    },
    [draft, editing, offlineEdit, onSubmit, onTabChange]
  );

  const form = (
    <ProductForm
      categories={categories}
      categoryRefusal={categoryRefusal}
      draft={draft}
      editing={editing}
      onChange={onChange}
      onSubmit={handleSubmit}
      showRequired={showRequired}
    />
  );

  const { description, submitLabel } = dialogTexts(product, isPending);

  return (
    <>
      <DialogHeader>
        <DialogTitle>{product ? product.name : "Novo produto"}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
      </DialogHeader>
      <div className={FORM_ELEMENT_CLASS}>
        <DialogBody ref={bodyRef}>
          <ResultNotice
            error={error}
            errorExtra={errorExtra}
            notice={notice}
            regionRef={feedbackRef}
          />
          {isOffline || offlineReason ? (
            <OfflineNotice tryNow={editing}>
              {editing
                ? "O que você digitou fica aqui até a janela fechar."
                : "Cadastrar funciona e é enviado depois."}
            </OfflineNotice>
          ) : null}
          {product ? (
            <ProductTabs
              dataInvalid={dataInvalid}
              focusPrice={focusPrice}
              focusVariantId={focusVariantId}
              form={form}
              onProductUpdated={onProductUpdated}
              onTabChange={onTabChange}
              onUnsent={handleUnsent}
              onVariantsDraftChange={onVariantsDraftChange}
              organizationId={organizationId}
              product={product}
              tab={tab}
              variantsDraft={variantsDraft}
            />
          ) : (
            form
          )}
        </DialogBody>
        {offlineReason ? (
          <p
            className={cn(FORM_NOTICE_CLASS, SUPPORT_CLASS)}
            id={PRODUCT_OFFLINE_REASON_ID}
          >
            Não dá para salvar agora.
          </p>
        ) : null}
        <DialogFooter>
          {stockHref === null ? null : (
            <SeeStockLink href={stockHref} onLeave={onLeave} />
          )}
          {closeOnly ? (
            // the same way out as × and Esc: what was typed is kept, and a save on its way holds the dialog
            <DialogClose
              render={
                <Button disabled={isPending} size="xl" variant="outline" />
              }
            >
              Fechar
            </DialogClose>
          ) : (
            <>
              <Button
                disabled={isPending}
                onClick={onCancel}
                size="xl"
                type="button"
                variant="outline"
              >
                Cancelar
              </Button>
              <Button
                aria-describedby={
                  offlineEdit ? PRODUCT_OFFLINE_REASON_ID : undefined
                }
                aria-disabled={offlineEdit || undefined}
                disabled={isPending}
                form={PRODUCT_FORM_ID}
                size="xl"
                type="submit"
              >
                {submitLabel}
              </Button>
            </>
          )}
        </DialogFooter>
      </div>
    </>
  );
}

/**
 * "Ver estoque": the dialog closes and keeps what was typed (as Esc does) and the Estoque opens with no load of the
 * page, so the draft is still there when the person comes back and the link works without a connection. A click that
 * asks for a new tab or window keeps the browser's own way.
 */
function SeeStockLink({
  href,
  onLeave,
}: {
  href: string;
  onLeave: () => void;
}) {
  const keepList = useListLeave();
  const handleClick = useLeavingClick(onLeave, () => {
    keepList();
    leaveForReturn();
    navigateInApp(href);
  });
  return (
    <LinkButton
      className="md:mr-auto md:self-center"
      href={href}
      onClick={handleClick}
      size="sm"
      variant="ghost"
    >
      Ver estoque
    </LinkButton>
  );
}

/** The first focus: the name for the data, the tab itself for the variants and the images (the arrows move on). */
function firstFocus(tab: ProductTab): () => HTMLElement | boolean {
  return () =>
    (tab === "dados"
      ? document.getElementById("product-name")
      : document.querySelector<HTMLElement>(
          '[data-slot="dialog-content"] [role="tab"][aria-selected="true"]'
        )) ?? true;
}

/**
 * A product in the form dialog (the whole screen on a phone): a new one in one step (name, price, stock, and
 * "Mais detalhes"), and one that exists in three tabs, Dados · Variantes · Imagens. Changing tabs is not a step of the
 * history and loses nothing typed in another tab. Esc, "Fechar" and the step back close it and keep the data typed;
 * only "Cancelar" and a save throw it away. Nothing closes while a save is on its way, and a tap on the veil does
 * nothing.
 */
export function ProductDialog({
  finalFocus,
  onClosed,
  onDismiss,
  open,
  ...body
}: ProductDialogProps) {
  const { isPending, product, tab } = body;
  const guarded = useGuardedDialog({
    busy: isPending,
    onClosed,
    onDismiss,
  });
  return (
    <Dialog
      disablePointerDismissal
      onOpenChange={guarded.onOpenChange}
      onOpenChangeComplete={guarded.onOpenChangeComplete}
      open={open}
    >
      <DialogContent
        className={product ? undefined : "md:max-w-[36rem]"}
        finalFocus={finalFocus}
        initialFocus={firstFocus(product ? tab : "dados")}
        layout="form"
      >
        <ProductDialogBody {...body} onLeave={onDismiss} />
      </DialogContent>
    </Dialog>
  );
}

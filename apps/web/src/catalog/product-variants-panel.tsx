import type {
  ProductReadModel,
  ProductVariantConfigurationReadModel,
} from "@polaris/contracts";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { Figure } from "@/ui/figure";
import { InsetBlock } from "@/ui/inset-block";
import { ReadErrorNotice } from "@/ui/read-error-notice";
import { ResultAlert } from "@/ui/result-notice";
import { FieldSkeleton, SectionHeadSkeleton } from "@/ui/skeleton";
import { SlowReadNote } from "@/ui/slow-read-note";
import { SUPPORT_CLASS } from "@/ui/title-class";
import { countText } from "../lib/count-text";
import { focusIsLost, focusLater } from "../lib/focus";
import { orpcClient } from "../lib/orpc";
import { readWithRetry } from "../lib/read-with-retry";
import { useFocusTitleWhenGone } from "../lib/use-focus-title-when-gone";
import type { VariantReread } from "./product-variant-parts";
import { ProductVariantPriceSection } from "./product-variant-price-section";
import { ProductVariantSkuSection } from "./product-variant-sku-section";
import { ProductVariantConfigurationForm } from "./product-variants-form";
import {
  optionLabel,
  type VariantConfigurationDraft,
  variantErrorMessage,
} from "./product-variants-model";

interface ProductVariantsPanelProps {
  /** What was typed in the configuration before the dialog closed by Esc, × or the step back. */
  configurationDraft: VariantConfigurationDraft | null;
  /** The list price of the first variant takes the focus once the variants are shown ("Alterar preço"). */
  focusPrice?: boolean | undefined;
  /** The variant the address named: its SKU field takes the focus once the variants are shown. */
  focusVariantId: string | null;
  onConfigurationDraftChange: (
    productId: string,
    draft: VariantConfigurationDraft | null
  ) => void;
  onProductUpdated: (product: ProductReadModel) => void;
  organizationId: string;
  product: ProductReadModel;
}

type VariantShapeHelp = "long" | "short";

/** Nobody took the focus elsewhere: it is lost, or still where opening the tab (or "Tentar novamente") left it. */
function focusWasNotMoved(panel: HTMLElement | null): boolean {
  return (
    focusIsLost() ||
    document.activeElement === panel ||
    (document.activeElement?.matches(
      '[data-slot="dialog-content"], [role="tab"][aria-selected="true"]'
    ) ??
      false)
  );
}

/**
 * The SKU and the price of the default variant, the sections every product without a configuration shows: the head of
 * the section, the field and the button that saves it below, at the right. The configuration form that comes under
 * them, and the list of a configured product, enter below and the panel grows downwards.
 */
function VariantSectionShape({
  help,
  separated,
}: {
  help: VariantShapeHelp;
  separated: boolean;
}) {
  return (
    <div
      className={
        separated ? "grid gap-3 border-border border-t pt-4" : "grid gap-3"
      }
      data-variant-shape=""
    >
      <SectionHeadSkeleton help={help} />
      <FieldSkeleton action />
    </div>
  );
}

function ConfiguredVariants({
  configuration,
}: {
  configuration: ProductVariantConfigurationReadModel;
}) {
  return (
    <section
      aria-labelledby="product-variants-configured-title"
      className="grid gap-3 border-border border-t px-(--card-spacing) pt-4"
    >
      <div className="grid gap-0.5">
        <h3 className="text-section" id="product-variants-configured-title">
          Variantes cadastradas
        </h3>
        <p className={SUPPORT_CLASS} role="status">
          {countText(configuration.variants.length, "variante", "variantes")}.
          Não dá para incluir, trocar nem remover combinações. SKU e preço podem
          mudar.
        </p>
      </div>
      <ul aria-label="Variantes cadastradas" className="grid gap-2">
        {configuration.variants.map((variant, index) => (
          <li key={variant.id}>
            <InsetBlock className="flex items-baseline gap-3 px-3 py-2">
              <Figure className={SUPPORT_CLASS}>{index + 1}</Figure>
              <span className="min-w-0 [overflow-wrap:anywhere]">
                {variant.values
                  .map(
                    (value) =>
                      `${optionLabel(value.optionName)}: ${value.optionValueName}`
                  )
                  .join(" · ")}
              </span>
            </InsetBlock>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * The tab "Variantes" of the product dialog: the SKU and the price of each variant, and the first configuration of the
 * options. Each part saves by its own button, as before the dialog; the dialog's title names the product.
 */
export function ProductVariantsPanel({
  configurationDraft,
  focusPrice = false,
  focusVariantId,
  onConfigurationDraftChange,
  onProductUpdated,
  organizationId,
  product,
}: ProductVariantsPanelProps) {
  const readKey = `${organizationId}:${product.id}`;
  const [loaded, setLoaded] = useState<{
    configuration: ProductVariantConfigurationReadModel;
    key: string;
  } | null>(null);
  // the variants of another product or store are never shown: they belong to the read that brought them
  const configuration = loaded?.key === readKey ? loaded.configuration : null;
  const [isLoading, setIsLoading] = useState(true);
  const [failure, setFailure] = useState<{
    key: string;
    message: string;
  } | null>(null);
  const loadError = failure?.key === readKey ? failure.message : null;
  const [notice, setNotice] = useState<string | null>(null);
  const noticeRef = useRef<HTMLDivElement>(null);
  const requestId = useRef(0);
  const inFlight = useRef<Promise<VariantReread> | null>(null);
  const askedOutsideSection = useRef<boolean>(false);
  const readsOvertakenBySave = useRef<Set<number>>(new Set());

  // two sections asking at once share the read in the air: the second ask would cancel the first and leave its notice
  const readVariants = useCallback(
    (fromSection: boolean): Promise<VariantReread> => {
      if (!fromSection) {
        askedOutsideSection.current = true;
      }
      if (inFlight.current) {
        return inFlight.current;
      }
      askedOutsideSection.current = !fromSection;
      requestId.current += 1;
      const id = requestId.current;
      const isCurrent = () => requestId.current === id;
      // a save that took the place of this read already put the newest variants on screen: its askers have their answer
      const discarded = (): VariantReread => {
        const overtaken = readsOvertakenBySave.current.delete(id);
        return overtaken ? { ok: true } : { message: null, ok: false };
      };
      setIsLoading(true);
      const read = readWithRetry(
        (signal) =>
          orpcClient.product.getVariants(
            { id: product.id, organizationId },
            { signal }
          ),
        { isCurrent }
      ).then(
        (result): VariantReread => {
          if (!isCurrent()) {
            return discarded();
          }
          setLoaded({ configuration: result, key: readKey });
          setFailure(null);
          setIsLoading(false);
          return { ok: true };
        },
        (error: unknown): VariantReread => {
          const message = variantErrorMessage(error, "as variantes");
          if (!isCurrent()) {
            return discarded();
          }
          // a read only the sections asked for says why inside them, beside the button that asked: one reason, one place
          setFailure(
            askedOutsideSection.current ? { key: readKey, message } : null
          );
          setIsLoading(false);
          return { message, ok: false };
        }
      );
      inFlight.current = read;
      read.finally(() => {
        if (inFlight.current === read) {
          inFlight.current = null;
        }
      });
      return read;
    },
    [organizationId, product.id, readKey]
  );
  const load = useCallback(() => readVariants(false), [readVariants]);
  const loadForSection = useCallback(() => readVariants(true), [readVariants]);

  useEffect(() => {
    load();
    return () => {
      requestId.current += 1;
      inFlight.current = null;
      readsOvertakenBySave.current.clear();
    };
  }, [load]);

  // a save brings the newest version: a read still in the air may carry an older one and must not take its place
  const acceptSaved = useCallback(
    (result: ProductVariantConfigurationReadModel) => {
      if (inFlight.current) {
        readsOvertakenBySave.current.add(requestId.current);
      }
      requestId.current += 1;
      inFlight.current = null;
      setLoaded({ configuration: result, key: readKey });
      setFailure(null);
      setIsLoading(false);
    },
    [readKey]
  );

  // configured meanwhile (another device, or the read after a conflict): a draft of the first configuration is moot
  const configured = configuration?.configured === true;
  useEffect(() => {
    if (configured && configurationDraft !== null) {
      onConfigurationDraftChange(product.id, null);
    }
  }, [configurationDraft, configured, onConfigurationDraftChange, product.id]);

  // the form that held the focus leaves with the save: the notice, in the page once this commits, takes it
  useEffect(() => {
    if (notice) {
      noticeRef.current?.focus();
    }
  }, [notice]);

  const handleConflict = useCallback(() => {
    load();
    onProductUpdated(product);
  }, [load, onProductUpdated, product]);

  const handleSectionReload = useCallback(() => {
    const read = loadForSection();
    onProductUpdated(product);
    return read;
  }, [loadForSection, onProductUpdated, product]);

  const handleConfigured = useCallback(
    (
      resultConfiguration: ProductVariantConfigurationReadModel,
      updatedProduct: ProductReadModel
    ) => {
      acceptSaved(resultConfiguration);
      setNotice("Variantes configuradas e salvas.");
      onProductUpdated(updatedProduct);
    },
    [acceptSaved, onProductUpdated]
  );

  const handleSkuUpdated = useCallback(
    (
      resultConfiguration: ProductVariantConfigurationReadModel,
      updatedProduct: ProductReadModel
    ) => {
      acceptSaved(resultConfiguration);
      onProductUpdated(updatedProduct);
    },
    [acceptSaved, onProductUpdated]
  );

  const firstRead = !configuration && (isLoading || loadError === null);
  const retryShown = loadError !== null && !firstRead;
  const focus = useFocusTitleWhenGone<HTMLDivElement>(retryShown);
  // the field asked for, once: it is in the page when the variants are shown
  const focused = useRef<boolean>(false);
  useEffect(() => {
    if (focused.current || !configuration) {
      return;
    }
    // the list names no variant: the price is asked of a product that has one
    const target = configuration.variants.find(
      (variant, index) =>
        (focusPrice && index === 0) || variant.id === focusVariantId
    );
    if (!target) {
      return;
    }
    focused.current = true;
    focusLater(() => {
      // the price is asked from the menu, with the dialog open while it loads: whoever went elsewhere stays there
      if (focusPrice && !focusWasNotMoved(focus.title.current)) {
        return;
      }
      const name = focusPrice ? "price" : "sku";
      const field = document.getElementById(
        `product-variant-${name}-${target.id}`
      );
      field?.focus();
      if (focusPrice) {
        // the button that saves the price, the last of its form, comes into view too: a title of two lines leaves it
        // under the footer
        [...(field?.closest("form")?.querySelectorAll("button") ?? [])]
          .at(-1)
          ?.scrollIntoView({ block: "nearest" });
      }
    });
  }, [configuration, focus.title, focusPrice, focusVariantId]);
  // a conflict reads the variants again, and a product configured meanwhile swaps the form, with its failure notice and the focus in it, for the variants
  const formShown = configuration !== null && !configuration.configured;
  const formFocus = useFocusTitleWhenGone<HTMLDivElement>(
    formShown,
    focus.title
  );
  let content: ReactNode = null;
  if (firstRead) {
    content = (
      <div aria-busy="true" role="status">
        <span className="sr-only">Carregando variantes…</span>
        <div aria-hidden="true" className="grid gap-4">
          <VariantSectionShape help="short" separated={false} />
          <VariantSectionShape help="long" separated />
        </div>
        <p className={`${SUPPORT_CLASS} min-h-4.5`}>
          <SlowReadNote announce={false} />
        </p>
      </div>
    );
  } else if (configuration?.configured) {
    content = <ConfiguredVariants configuration={configuration} />;
  } else if (configuration) {
    content = (
      <ProductVariantConfigurationForm
        configuration={configuration}
        draft={configurationDraft}
        key={readKey}
        onBlur={formFocus.onBlur}
        onConfigured={handleConfigured}
        onConflict={handleConflict}
        onDraftChange={onConfigurationDraftChange}
        onFocus={formFocus.onFocus}
        onSkuCleared={handleSkuUpdated}
        organizationId={organizationId}
        product={product}
      />
    );
  } else if (loadError) {
    content = (
      <ReadErrorNotice
        message={loadError}
        onBlur={focus.onBlur}
        onFocus={focus.onFocus}
        onRetry={load}
      />
    );
  }

  // no card around it: the sections keep their rules between them, without the side spacing of a card. Only a section
  // that opens the panel loses the rule and the space above: a notice that opens it has a border of its own
  return (
    <div
      className="focus-ring grid gap-4 rounded-sm [--card-spacing:0px] [&>section:first-child]:border-t-0 [&>section:first-child]:pt-0"
      ref={focus.title}
      tabIndex={-1}
    >
      {notice ? (
        <ResultAlert ref={noticeRef} tone="success">
          {notice}
        </ResultAlert>
      ) : null}
      {configuration && loadError ? (
        <ReadErrorNotice
          busy={isLoading}
          message={loadError}
          onBlur={focus.onBlur}
          onFocus={focus.onFocus}
          onRetry={load}
          tone="warning"
        />
      ) : null}
      {configuration ? (
        <>
          <ProductVariantSkuSection
            configuration={configuration}
            key={`sku:${readKey}`}
            onReload={handleSectionReload}
            onUpdated={handleSkuUpdated}
            organizationId={organizationId}
            productId={product.id}
          />
          <ProductVariantPriceSection
            configuration={configuration}
            key={`price:${readKey}`}
            onReload={handleSectionReload}
            onUpdated={handleSkuUpdated}
            organizationId={organizationId}
            productId={product.id}
          />
        </>
      ) : null}
      {content}
    </div>
  );
}

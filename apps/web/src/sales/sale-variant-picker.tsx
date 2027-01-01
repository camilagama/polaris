import type { InventoryBalanceEntryReadModel } from "@polaris/contracts";
import SearchIcon from "lucide-react/dist/esm/icons/search";
import ShoppingBagIcon from "lucide-react/dist/esm/icons/shopping-bag";
import {
  type ComponentProps,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { describedByIds } from "@/lib/described-by";
import { withoutRetryAsk } from "@/lib/retry-notice";
import { cn } from "@/lib/utils";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxFooter,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/ui/combobox";
import { EmptyState } from "@/ui/empty-state";
import { Field, FieldError, FieldLabel } from "@/ui/field";
import { MoneyText } from "@/ui/hidden-values";
import { InputGroup, InputGroupAddon } from "@/ui/input-group";
import { RetryButton } from "@/ui/retry-button";
import {
  isSearchClearPress,
  keepSearchFocus,
  SEARCH_CANCEL_HIDDEN_CLASS,
  SearchClearButton,
  SearchHint,
  useNarrowHint,
} from "@/ui/search-field";
import { NAME_CLASS } from "@/ui/title-class";
import { ProductThumbnail } from "../catalog/product-thumbnail";
import { STOCK_QUERY_MAX } from "../catalog/products-link-model";
import { useMediaThumbsEnabled } from "../lib/media-thumbs-flag";
import { orpcClient } from "../lib/orpc";
import { readWithRetry } from "../lib/read-with-retry";
import { plainReadErrorMessage } from "../lib/rpc-error";
import { useDebouncedValue } from "../lib/use-debounced-value";
import { NewProductLink } from "./sale-fields";
import type { Loadable } from "./sale-form-model";
import {
  type PickerOption,
  type PickerRead,
  pickerErrorMessage,
  pickerView,
  storeHasNothingToSell,
  variantSearchRequest,
  variantSearchText,
} from "./sale-variant-picker-model";

const SEARCH_DELAY_MS = 250;
const SEARCH_EXAMPLE = "Produto, variante ou SKU";
// the same width as the searches of Clientes and Produtos
const EXAMPLE_BELOW_REM = 15;

type BaseUIKeyboardEvent = Parameters<
  NonNullable<ComponentProps<typeof ComboboxInput>["onKeyDown"]>
>[0];

interface SearchResult {
  entries: readonly InventoryBalanceEntryReadModel[];
  more: boolean;
}

/**
 * One read per search, no matter how many products or variants exist: the
 * server returns variants with their balances, filtered by the typed text.
 */
type LocalSearch = (query: string) => Promise<SearchResult>;

function useVariantSearch(
  organizationId: string,
  text: string,
  localSearch: LocalSearch | undefined,
  withCover: boolean
) {
  const query = useDebouncedValue(text, SEARCH_DELAY_MS);
  const [load, setLoad] = useState<Loadable<PickerRead>>({
    status: "loading",
  });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    // Keep the previous matches visible while the next ones load.
    setLoad((previous) =>
      previous.status === "ready" ? previous : { status: "loading" }
    );
    const answeredFor = variantSearchText(query);
    const search: Promise<SearchResult> = localSearch
      ? localSearch(answeredFor)
      : readWithRetry(
          (signal) =>
            orpcClient.inventory.listBalances(
              variantSearchRequest(organizationId, query, withCover),
              { signal }
            ),
          { isCurrent: () => current }
        ).then((page) => ({
          entries: page.entries,
          more: page.nextCursor !== null,
        }));
    search
      .then((value) => {
        if (current) {
          setLoad({ status: "ready", value: { ...value, answeredFor } });
        }
      })
      .catch((error: unknown) => {
        if (current) {
          const message = localSearch
            ? plainReadErrorMessage("as variantes")
            : pickerErrorMessage(error);
          setLoad({ message, status: "error" });
        }
      });
    return () => {
      current = false;
    };
  }, [attempt, localSearch, organizationId, query, withCover]);

  const retry = useCallback(() => setAttempt((value) => value + 1), []);
  return { load, query, retry };
}

/**
 * A suggestion with the capa of its product at the left, in a box of fixed size so it is as tall with the photo as
 * with the marker. The capa is the product's, even when the variant has an image of its own.
 */
function VariantOption({
  option,
  thumbs,
}: {
  option: PickerOption;
  thumbs: boolean;
}) {
  if (!thumbs) {
    return <VariantOptionText option={option} />;
  }
  return (
    <span className="flex min-w-0 items-center gap-3">
      <ProductThumbnail
        assetId={option.entry.coverAssetId}
        name={option.entry.productName}
        size={32}
      />
      <span className="grid min-w-0 gap-0.5">
        <VariantOptionText option={option} />
      </span>
    </span>
  );
}

/** What a suggestion says: the full name, then the balance, the list price and the SKU (the warning tone when there is no balance). */
export function VariantOptionText({ option }: { option: PickerOption }) {
  return (
    <>
      <span className={NAME_CLASS}>{option.label}</span>
      <span
        className={cn(
          // a long SKU with no space must not push the list sideways
          "text-support [overflow-wrap:anywhere]",
          option.tone === "warning" ? "text-warning" : "text-muted-foreground"
        )}
      >
        <MoneyText inline text={option.detail} />
      </span>
    </>
  );
}

interface VariantSearchProps {
  /** Focus the field when it appears: the person asked to change the variant. */
  autoFocus?: boolean | undefined;
  error: string | undefined;
  /** Prefix of the element ids of this line. */
  id: string;
  /** Searches this device's collections instead of the server (no connection). */
  localSearch?: LocalSearch | undefined;
  /** Leaving the search without a choice (Escape, a touch outside, the focus going away) while changing a variant. */
  onCancel?: (() => void) | undefined;
  onPick: (entry: InventoryBalanceEntryReadModel) => void;
  organizationId: string;
  /** The variant already on the line: marked (`aria-selected`, check) in the suggestions. */
  selectedVariantId?: string | undefined;
}

export const saleItemPrefix = (draftId: string) => `sale-item-${draftId}`;
const searchFieldId = (prefix: string) => `${prefix}-search`;
export const saleItemSearchId = (draftId: string) =>
  searchFieldId(saleItemPrefix(draftId));

const DISMISS_REASONS = new Set(["escape-key", "focus-out", "outside-press"]);
// only what the person types: Base UI also writes the field when it closes (the label of the value, or empty)
const TYPING_REASONS = new Set(["input-change"]);
const optionLabel = (option: PickerOption) => option.label;
const sameOption = (left: PickerOption, right: PickerOption) =>
  left.id === right.id;

/**
 * Search-and-choose of sellable variants. The suggestions open in a popup anchored to the field (Base UI Combobox),
 * only when the person goes to the field (a touch or click on it, typing, ArrowDown), never by themselves when the
 * screen opens, and they float over the form: nothing under the field moves when they arrive. The arrows move through
 * them, Enter chooses the highlighted one (the first, while typing) and never submits the sale, Escape closes them.
 */
export function VariantSearch({
  autoFocus,
  error,
  id,
  localSearch,
  onCancel,
  onPick,
  organizationId,
  selectedVariantId,
}: VariantSearchProps) {
  const [text, setText] = useState("");
  // Base UI opens it on a touch or click on the field, on typing and on ArrowDown; never by itself
  const [requested, setRequested] = useState(Boolean(autoFocus));
  const thumbs = useMediaThumbsEnabled();
  const { load, retry } = useVariantSearch(
    organizationId,
    text,
    localSearch,
    thumbs
  );
  const view = pickerView(load, text);
  const answerIsCurrent = view.kind !== "ready" || view.current;
  const options = view.kind === "ready" ? view.options : [];
  const selected =
    options.find((option) => option.id === selectedVariantId) ?? null;
  const nothingToSell = storeHasNothingToSell(view);
  const open = requested && !nothingToSell;
  // the field and the line of its example: the list opens under both
  const fieldRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const clearRef = useRef<HTMLButtonElement>(null);
  const listActionRef = useRef<HTMLElement | null>(null);
  const setListAction = useCallback((node: HTMLElement | null) => {
    listActionRef.current = node;
  }, []);
  const searchId = searchFieldId(id);
  const errorId = `${id}-error`;
  const { hintId, placeholder } = useNarrowHint(
    inputRef,
    SEARCH_EXAMPLE,
    EXAMPLE_BELOW_REM
  );

  const handleInputValue = useCallback(
    (value: string, details: { reason: string }) => {
      if (TYPING_REASONS.has(details.reason)) {
        setText(value);
      }
    },
    []
  );
  const handleValue = useCallback(
    (option: PickerOption | null) => {
      if (option) {
        onPick(option.entry);
      }
    },
    [onPick]
  );
  const handleOpenChange = useCallback(
    (
      next: boolean,
      details: { cancel: () => void; event: Event; reason: string }
    ) => {
      // The floating list takes a press on the magnifier, the border or the example for one outside; while changing a variant,
      // leaving the list that way would leave the change
      const { target } = details.event;
      const onField =
        details.reason === "outside-press" &&
        target instanceof Node &&
        fieldRef.current?.contains(target);
      if (
        (onCancel && onField) ||
        isSearchClearPress(details, clearRef.current)
      ) {
        details.cancel();
        return;
      }
      setRequested(next);
      // the focus going to "Limpar busca" closes the list, which floats over what follows, without leaving the search
      const { relatedTarget } = details.event as { relatedTarget?: unknown };
      const toClear =
        Boolean(relatedTarget) && relatedTarget === clearRef.current;
      if (
        !(next || toClear) &&
        onCancel &&
        DISMISS_REASONS.has(details.reason)
      ) {
        onCancel();
      }
    },
    [onCancel]
  );
  // While the list is asked for, Base UI says when the search is left; once the focus on "Limpar busca" closed it,
  // Base UI no longer listens. Not `open`: with nothing to sell the list is never drawn and its link is outside.
  const handleLeave = useCallback(
    (event: FocusEvent<HTMLDivElement>) => {
      const next = event.relatedTarget;
      const windowLeft =
        next === null && document.activeElement === event.target;
      if (!(requested || windowLeft || event.currentTarget.contains(next))) {
        onCancel?.();
      }
    },
    [onCancel, requested]
  );
  // a press on the band of the field would take the focus (from "Limpar busca", from the action of the list) to the
  // page, which leaves the search
  const handleBandMouseDown = useCallback((event: MouseEvent) => {
    if (event.target === event.currentTarget) {
      event.preventDefault();
    }
  }, []);
  const handleClear = useCallback(() => {
    inputRef.current?.focus();
    setText("");
  }, []);
  const handleClearKeyDown = useCallback(
    (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onCancel?.();
      }
    },
    [onCancel]
  );
  // The button leaves the list when the read starts, which would drop the focus to the page: the field takes it first.
  const handleRetry = useCallback(() => {
    inputRef.current?.focus();
    retry();
  }, [retry]);
  const handleKeyDown = useCallback(
    (event: BaseUIKeyboardEvent) => {
      if (event.key === "Enter") {
        // Enter must never submit the whole sale from a search box; with an option highlighted, Base UI chooses it.
        event.preventDefault();
        if (!answerIsCurrent) {
          // the highlighted option belongs to the previous search: it is not chosen until the answer for the field arrives
          event.preventBaseUIHandler();
        }
      }
      // The popup is portaled: the browser's Tab goes on past it and closes the list on the way
      const listAction = open ? listActionRef.current : null;
      if (event.key === "Tab" && !event.shiftKey && listAction) {
        event.preventDefault();
        listAction.focus();
      }
      if (event.key === "Escape" && !open && onCancel) {
        onCancel();
      }
    },
    [answerIsCurrent, onCancel, open]
  );

  // Leaving the button: from the end of the page the browser would lose the place, so the field takes the focus first.
  // Tab forward is let through, and goes on from the input.
  const handleListActionKeyDown = useCallback((event: KeyboardEvent) => {
    if (event.key === "Tab" || event.key === "Escape") {
      if (event.shiftKey) {
        event.preventDefault();
      }
      inputRef.current?.focus();
    }
  }, []);

  return (
    <Field data-invalid={Boolean(error)}>
      <FieldLabel htmlFor={searchId}>Produto ou variante</FieldLabel>
      <Combobox
        autoHighlight
        filter={null}
        inputValue={text}
        isItemEqualToValue={sameOption}
        items={options}
        itemToStringLabel={optionLabel}
        onInputValueChange={handleInputValue}
        onOpenChange={handleOpenChange}
        onValueChange={handleValue}
        open={open}
        value={selected}
      >
        <div className="flex flex-col gap-1.5" ref={fieldRef}>
          <InputGroup onBlur={handleLeave} onMouseDown={handleBandMouseDown}>
            <InputGroupAddon>
              <SearchIcon aria-hidden="true" />
            </InputGroupAddon>
            <ComboboxInput
              aria-describedby={describedByIds(
                error ? errorId : undefined,
                hintId
              )}
              aria-invalid={error ? true : undefined}
              autoComplete="off"
              // only after "Trocar", which the person just pressed on this line
              autoFocus={autoFocus}
              className={SEARCH_CANCEL_HIDDEN_CLASS}
              // the search is cheap to type again: it does not hold the swap of the build (pwa/swap-guard.ts)
              data-swap-ignore=""
              id={searchId}
              maxLength={STOCK_QUERY_MAX}
              onKeyDown={handleKeyDown}
              placeholder={placeholder}
              ref={inputRef}
              type="search"
            />
            {text === "" ? null : (
              <SearchClearButton
                onClick={handleClear}
                onKeyDown={handleClearKeyDown}
                onMouseDown={keepSearchFocus}
                ref={clearRef}
              />
            )}
          </InputGroup>
          <SearchHint id={hintId} onMouseDown={keepSearchFocus}>
            {SEARCH_EXAMPLE}
          </SearchHint>
        </div>
        <ComboboxContent
          anchor={fieldRef}
          aria-busy={
            view.kind === "loading" || !answerIsCurrent ? true : undefined
          }
        >
          <ComboboxEmpty>
            {view.kind === "loading" ? view.message : null}
            {view.kind === "empty" ? view.message : null}
            {view.kind === "no-match" ? (
              <div className="grid justify-items-start gap-2">
                {/* a long word typed with no space must not push the list sideways */}
                <p className="min-w-0 [overflow-wrap:anywhere]">
                  {view.message}
                </p>
                <NewProductLink
                  href={view.href}
                  onKeyDown={handleListActionKeyDown}
                  ref={setListAction}
                />
              </div>
            ) : null}
            {view.kind === "error" ? (
              <div className="grid justify-items-start gap-2">
                <FieldError live="polite">
                  {withoutRetryAsk(view.message)}
                </FieldError>
                <RetryButton
                  onClick={handleRetry}
                  onKeyDown={handleListActionKeyDown}
                  ref={setListAction}
                />
              </div>
            ) : null}
          </ComboboxEmpty>
          <ComboboxList aria-label="Variantes encontradas">
            {(option: PickerOption) => (
              <ComboboxItem key={option.id} value={option}>
                <VariantOption option={option} thumbs={thumbs} />
              </ComboboxItem>
            )}
          </ComboboxList>
          {view.kind === "ready" && view.hint ? (
            <ComboboxFooter>{view.hint}</ComboboxFooter>
          ) : null}
        </ComboboxContent>
      </Combobox>
      <p aria-live="polite" className="sr-only" role="status">
        {open && view.kind === "ready" ? view.status : ""}
      </p>
      <FieldError id={errorId}>{error}</FieldError>
      {nothingToSell ? (
        <EmptyState art="sale" bare icon={ShoppingBagIcon} title={view.message}>
          <NewProductLink href={view.href} />
        </EmptyState>
      ) : null}
    </Field>
  );
}

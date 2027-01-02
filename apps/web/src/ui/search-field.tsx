"use client";

import SearchIcon from "lucide-react/dist/esm/icons/search";
import XIcon from "lucide-react/dist/esm/icons/x";
import {
  type ChangeEvent,
  type ComponentProps,
  type MouseEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useLayoutEffect,
  useId,
  useRef,
  useState,
} from "react";
import { describedByIds } from "@/lib/described-by";
import { cn } from "@/lib/utils";
import { SUPPORT_CLASS } from "./title-class";
import { Button } from "@/ui/button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/ui/input-group";

/* The search box of the lists (Produtos, Estoque): the magnifier at the start and, only while there is text, a
   "Limpar busca" button at the end that empties the field and gives the focus back to it. The name comes from the
   required `label` (there is no visible label above a search box). `type="search"` with the native cancel mark
   hidden, so there is one "X" and it is ours; the mobile keyboard shows "Buscar" (`enterKeyHint`). With touch the
   button has the 44 px area of every control (`touch-hit`) and the group the one of a field. Under `narrowBelowRem`
   (14 rem unless the screen asks for more; measured on the group, so it follows the text size) the placeholder is
   only "Buscar" and the screen's `placeholder` becomes a line under the field (`aria-describedby`): cut mid-word, a hint teaches nothing.
   A search `Combobox` of a screen does the same with `useNarrowHint` and `SearchHint`. */
const NARROW_FIELD_REM = 14;
const NARROW_PLACEHOLDER = "Buscar";

/* One "X" in every search, ours: the native cancel mark of `type="search"` is hidden and `SearchClearButton` takes its
   place, in the `SearchField` and in the search `Combobox` of a screen. */
const SEARCH_CANCEL_HIDDEN_CLASS =
  "[&::-webkit-search-cancel-button]:hidden [&::-webkit-search-cancel-button]:appearance-none";

function SearchClearButton(
  props: Pick<
    ComponentProps<typeof Button>,
    "disabled" | "onClick" | "onKeyDown" | "onMouseDown" | "ref"
  >
) {
  return (
    <Button
      {...props}
      aria-label="Limpar busca"
      className="mr-1"
      size="icon-sm"
      type="button"
      variant="ghost"
    >
      <XIcon aria-hidden="true" />
    </Button>
  );
}

/* For a `Combobox`, whose list closes, and whose search is left, on anything outside the input: the button is part of
   the field, so a press on it neither takes the focus (`keepSearchFocus`) nor closes the list (`isSearchClearPress`). */
const keepSearchFocus = (event: MouseEvent) => event.preventDefault();

function isSearchClearPress(
  { event, reason }: { event: Event; reason: string },
  button: HTMLButtonElement | null
) {
  return (
    reason === "outside-press" &&
    button !== null &&
    button.contains(event.target as Node)
  );
}

interface SearchFieldProps
  extends Omit<
    ComponentProps<"input">,
    | "aria-label"
    | "aria-labelledby"
    | "onChange"
    | "ref"
    | "type"
    | "value"
    | "enterKeyHint"
  > {
  className?: string;
  hintClassName?: string;
  /** The accessible name of the field: required, there is no visible label. */
  label: string;
  /** The width of the group, in rem, under which the hint goes under the field; a longer hint needs a larger number. */
  narrowBelowRem?: number;
  onValueChange: (value: string) => void;
  value: string;
}

function useNarrow(
  input: RefObject<HTMLInputElement | null>,
  belowRem: number
) {
  const [narrow, setNarrow] = useState(false);
  useLayoutEffect(() => {
    const group = input.current?.parentElement;
    if (!group) {
      return;
    }
    const measure = () => {
      const root = Number.parseFloat(
        getComputedStyle(document.documentElement).fontSize
      );
      setNarrow(group.getBoundingClientRect().width < belowRem * root);
    };
    measure();
    if (typeof ResizeObserver === "undefined") {
      return;
    }
    const observer = new ResizeObserver(measure);
    observer.observe(group);
    return () => observer.disconnect();
  }, [input, belowRem]);
  return narrow;
}

/* The example of a search field: its `placeholder`, or, with the group of `input` under `belowRem`, "Buscar" there and
   `hintId` for the `SearchHint` that carries the example under the field. */
function useNarrowHint(
  input: RefObject<HTMLInputElement | null>,
  example: string | undefined,
  belowRem: number
) {
  const id = useId();
  const narrow = useNarrow(input, belowRem);
  const hinted = narrow && example !== undefined && example !== "";
  return {
    hintId: hinted ? id : undefined,
    placeholder: hinted ? NARROW_PLACEHOLDER : example,
  };
}

/* The line of the example under the field; nothing without an `id`. */
function SearchHint({
  children,
  id,
  ...props
}: Pick<ComponentProps<"p">, "className" | "id" | "onMouseDown"> & {
  children: ReactNode;
}) {
  return id === undefined ? null : (
    <p {...props} className={cn(SUPPORT_CLASS, props.className)} id={id}>
      {children}
    </p>
  );
}

function SearchField({
  className,
  hintClassName,
  label,
  narrowBelowRem = NARROW_FIELD_REM,
  onValueChange,
  placeholder,
  value,
  ...props
}: SearchFieldProps) {
  const ref = useRef<HTMLInputElement>(null);
  const { hintId, placeholder: shown } = useNarrowHint(
    ref,
    placeholder,
    narrowBelowRem
  );
  const handleChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => onValueChange(event.target.value),
    [onValueChange]
  );
  const handleClear = useCallback(() => {
    onValueChange("");
    ref.current?.focus();
  }, [onValueChange]);

  const describedBy = describedByIds(props["aria-describedby"], hintId);

  return (
    <>
      <InputGroup className={className}>
        <InputGroupAddon>
          <SearchIcon aria-hidden="true" />
        </InputGroupAddon>
        <InputGroupInput
          autoComplete="off"
          {...props}
          aria-describedby={describedBy}
          aria-label={label}
          className={SEARCH_CANCEL_HIDDEN_CLASS}
          // a search is cheap to type again: it does not hold the swap of the build (pwa/swap-guard.ts)
          data-swap-ignore=""
          enterKeyHint="search"
          onChange={handleChange}
          placeholder={shown}
          ref={ref}
          type="search"
          value={value}
        />
        {value === "" ? null : <SearchClearButton onClick={handleClear} />}
      </InputGroup>
      <SearchHint className={hintClassName} id={hintId}>
        {placeholder}
      </SearchHint>
    </>
  );
}

export {
  isSearchClearPress,
  keepSearchFocus,
  SEARCH_CANCEL_HIDDEN_CLASS,
  SearchClearButton,
  SearchField,
  SearchHint,
  useNarrowHint,
};

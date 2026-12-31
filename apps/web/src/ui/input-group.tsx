"use client";

import { Input as InputPrimitive } from "@base-ui/react/input";
import { cva, type VariantProps } from "class-variance-authority";
import {
  type ComponentProps,
  type FocusEvent,
  type MouseEvent,
  useCallback,
  useRef,
} from "react";
import { cn } from "@/lib/utils";

/* The Polaris text field. With touch the 44 px area comes from the group itself (touch-hit-field): a touch on the
   band above or below the field focuses the text. No role: one field (with or without the "R$" beside it) is no
   group of controls, and a nameless group would only add "group" to what the screen reader says. */
function InputGroup({
  className,
  onClick,
  onMouseDown,
  ...props
}: ComponentProps<"div">) {
  // A press on the band (or on the "R$") of the focused field would blur it, and the click would focus it anew:
  // a new focus selects a number that the person was placing the caret in.
  const keepFocusOnBand = useCallback(
    (event: MouseEvent<HTMLDivElement>) => {
      onMouseDown?.(event);
      const group = event.currentTarget;
      if (
        event.target === group &&
        group.querySelector("[data-slot=input-group-control]") ===
          document.activeElement
      ) {
        event.preventDefault();
      }
    },
    [onMouseDown]
  );
  const focusOnBand = useCallback(
    (event: MouseEvent<HTMLDivElement>) => {
      onClick?.(event);
      if (event.target === event.currentTarget) {
        event.currentTarget
          .querySelector<HTMLElement>("[data-slot=input-group-control]")
          ?.focus();
      }
    },
    [onClick]
  );
  return (
    // The click only helps the pointer (the band around the field focuses it); the keyboard reaches the
    // control itself, so the wrapper needs no key handler.
    // biome-ignore lint/a11y/noNoninteractiveElementInteractions: see above
    // biome-ignore lint/a11y/noStaticElementInteractions: see above
    // biome-ignore lint/a11y/useKeyWithClickEvents: see above
    <div
      className={cn(
        "group/input-group touch-hit-field relative flex h-ctl-md touch:h-11 w-full min-w-0 items-center rounded-md border border-input outline-none motion-full:transition-[border-color,box-shadow] has-[[data-slot=input-group-control]:focus-visible]:border-ring has-[[data-slot][aria-invalid=true]]:border-destructive has-[[data-slot=input-group-control][aria-disabled=true]]:bg-muted has-disabled:bg-muted has-[[data-slot=input-group-control][aria-disabled=true]]:opacity-50 has-disabled:opacity-50 has-[[data-slot=input-group-control]:focus-visible]:ring-[3px] has-[[data-slot=input-group-control]:focus-visible]:ring-ring/30 has-[[data-slot][aria-invalid=true]]:focus-within:ring-[3px] has-[[data-slot][aria-invalid=true]]:focus-within:ring-destructive/25 dark:bg-input/15 dark:has-[[data-slot=input-group-control][aria-disabled=true]]:bg-muted dark:has-disabled:bg-muted has-[>[data-align=inline-end]]:[&>input]:pr-1.5 has-[>[data-align=inline-start]]:[&>input]:pl-1.5",
        className
      )}
      data-slot="input-group"
      onClick={focusOnBand}
      onMouseDown={keepFocusOnBand}
      {...props}
    />
  );
}

/* Text beside the control (the "R$" of a price). It lets the pointer through, so a click on it lands on the band
   of the group and focuses the control; the text stays in the accessibility tree. Only inline: the block
   alignments come back with the first screen that needs them. */
const inputGroupAddonVariants = cva(
  "pointer-events-none flex h-auto select-none items-center justify-center gap-2 py-1.5 text-muted-foreground text-sm [&>svg:not([class*='size-'])]:size-4",
  {
    defaultVariants: {
      align: "inline-start",
    },
    variants: {
      align: {
        "inline-end": "order-last pr-3",
        "inline-start": "order-first pl-3",
      },
    },
  }
);

function InputGroupAddon({
  className,
  align = "inline-start",
  ...props
}: ComponentProps<"div"> & VariantProps<typeof inputGroupAddonVariants>) {
  return (
    <div
      className={cn(inputGroupAddonVariants({ align }), className)}
      data-align={align}
      data-slot="input-group-addon"
      {...props}
    />
  );
}

type InputHandlers = Pick<
  ComponentProps<"input">,
  "onBlur" | "onFocus" | "onMouseDown" | "onMouseUp"
>;

/* A filled number is replaced by typing, not appended to: the field selects its content when it receives the focus.
   The press that gives the focus places the caret after the focus event, so a press selects on release instead, and
   keeps a range dragged with the mouse. A press on a focused field with everything selected drops the selection
   first: left there, a finger on it keeps it instead of placing the caret, and a mouse drags the text away instead of
   choosing a part. A field that was still the active element when it blurred is not selected again: the window went
   away, and coming back is no new focus. */
function useSelectOnFocus(
  enabled: boolean,
  { onBlur, onFocus, onMouseDown, onMouseUp }: InputHandlers
) {
  const pressing = useRef<boolean>(false);
  const windowLeft = useRef<boolean>(false);
  return {
    onBlur(event: FocusEvent<HTMLInputElement>) {
      onBlur?.(event);
      pressing.current = false;
      windowLeft.current = document.activeElement === event.currentTarget;
    },
    onFocus(event: FocusEvent<HTMLInputElement>) {
      onFocus?.(event);
      const returning = windowLeft.current;
      windowLeft.current = false;
      if (enabled && !(returning || pressing.current)) {
        event.currentTarget.select();
      }
    },
    onMouseDown(event: MouseEvent<HTMLInputElement>) {
      onMouseDown?.(event);
      const input = event.currentTarget;
      const focused = document.activeElement === input;
      // another button may never release on the field (a context menu takes it): that focus selects at once
      pressing.current = enabled && !focused && event.button === 0;
      const { length } = input.value;
      if (
        enabled &&
        focused &&
        event.button === 0 &&
        !event.shiftKey &&
        input.selectionStart === 0 &&
        input.selectionEnd === length
      ) {
        input.setSelectionRange(length, length);
      }
    },
    onMouseUp(event: MouseEvent<HTMLInputElement>) {
      onMouseUp?.(event);
      const input = event.currentTarget;
      const pressed = pressing.current;
      pressing.current = false;
      // select() would focus a field whose press was cancelled
      if (
        pressed &&
        document.activeElement === input &&
        input.selectionStart === input.selectionEnd
      ) {
        event.preventDefault();
        input.select();
      }
    },
  };
}

/* The control inside the group: no border of its own (border, focus and error belong to the group). 16 px only with
   touch (iOS zooms in below that). A number field (`inputMode` numeric or decimal) selects its content on focus;
   `selectOnFocus={false}` takes a long identifier, corrected digit by digit, out of that. */
function InputGroupInput({
  className,
  onBlur,
  onFocus,
  onMouseDown,
  onMouseUp,
  selectOnFocus = true,
  ...props
}: ComponentProps<"input"> & { selectOnFocus?: boolean | undefined }) {
  const handlers = useSelectOnFocus(
    selectOnFocus &&
      (props.inputMode === "numeric" || props.inputMode === "decimal"),
    { onBlur, onFocus, onMouseDown, onMouseUp }
  );
  return (
    <InputPrimitive
      className={cn(
        "h-full w-full min-w-0 flex-1 bg-transparent px-3 text-sm touch:text-base outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed aria-disabled:cursor-not-allowed",
        className
      )}
      data-slot="input-group-control"
      {...props}
      {...handlers}
    />
  );
}

/* A text area in a group (a note of several lines): the group is `h-auto items-stretch` there, so it grows with the
   text; the area is a native element, resized by the person only downward. */
function InputGroupTextarea({
  className,
  ...props
}: ComponentProps<"textarea">) {
  return (
    <textarea
      className={cn(
        "min-h-20 w-full min-w-0 flex-1 resize-y bg-transparent px-3 py-2 text-sm touch:text-base outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed",
        className
      )}
      data-slot="input-group-control"
      {...props}
    />
  );
}

export { InputGroup, InputGroupAddon, InputGroupInput, InputGroupTextarea };

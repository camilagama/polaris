import type * as React from "react";
import { type ReactNode, useCallback, useEffect, useId, useRef } from "react";
import { cn } from "@/lib/utils";
import { escapeKeeps } from "@/lib/escape-keeps";
import { focusLater } from "@/lib/focus";
import { Button, WRAPPING_LABEL_CLASS } from "./button";
import { InsetBlock } from "./inset-block";

interface InlineConfirmProps {
  /** The action, as in "Confirmar <action> de <object>": "remoção", "a anonimização". */
  action: string;
  /** Both buttons wait while the command runs. */
  busy?: boolean;
  /** The sentence the screen writes: what happens and what stays. */
  children: ReactNode;
  className?: string;
  confirmLabel: ReactNode;
  /** Extra props of the destructive button (a screen that needs the connection marks it `aria-disabled`). */
  confirmProps?: Omit<
    React.ComponentProps<typeof Button>,
    "children" | "onClick" | "type" | "variant"
  >;
  /**
   * `false` when the screen draws again a box that was already open (its list left and came back): nobody asked for it
   * now, so the focus stays where it is. Read once, when the box is drawn.
   */
  focusOnMount?: boolean;
  /** "Manter <object>": what is left as it is. */
  keepLabel: string;
  /** What the box names, as in "Confirmar <action> de <object>". */
  object: string;
  onConfirm: () => void;
  /** Keep, or Esc: the screen closes the box. */
  onKeep: () => void;
  /**
   * The button that opened the box. It is read after the screen has closed the box, so a button the box replaced is
   * found again; focus goes back to it on keep and on Esc.
   */
  opener: () => HTMLElement | null;
}

/**
 * The confirmation of something that cannot be undone, asked in the row itself in place of the row's actions. It is a
 * `group`, never an `alertdialog`: it promises no modal (nothing traps the focus and the rest of the page stays live).
 * The focus enters the box when it opens (the first Tab lands on keeping, the safe answer), and keeping or Esc gives it
 * back to the button that opened it.
 */
function InlineConfirm({
  action,
  busy = false,
  children,
  className,
  confirmLabel,
  confirmProps,
  focusOnMount = true,
  keepLabel,
  object,
  onConfirm,
  onKeep,
  opener,
}: InlineConfirmProps) {
  const phraseId = useId();
  const boxRef = useRef<HTMLDivElement>(null);
  const entersOnMount = useRef(focusOnMount);
  const drawnAgainBusy = useRef(busy && !focusOnMount);
  useEffect(() => {
    if (entersOnMount.current) {
      focusLater(() => boxRef.current?.focus());
    }
  }, []);
  useEffect(() => {
    if (!busy) {
      drawnAgainBusy.current = false;
    } else if (!drawnAgainBusy.current) {
      boxRef.current?.focus();
    }
  }, [busy]);
  const keep = useCallback(() => {
    onKeep();
    focusLater(() => opener()?.focus());
  }, [onKeep, opener]);
  const keepUnlessBusy = useCallback(() => {
    if (!busy) {
      keep();
    }
  }, [busy, keep]);
  const handleKeyDown = escapeKeeps(true, keepUnlessBusy);
  return (
    <InsetBlock
      aria-describedby={phraseId}
      aria-label={`Confirmar ${action} de ${object}`}
      className={cn("focus-ring grid gap-3 p-3", className)}
      onKeyDown={handleKeyDown}
      ref={boxRef}
      role="group"
      tabIndex={-1}
      tone="destructive"
    >
      <p className="text-pretty text-support" id={phraseId}>
        {children}
      </p>
      <div className="flex flex-wrap gap-3">
        <Button
          className={WRAPPING_LABEL_CLASS}
          disabled={busy}
          onClick={keep}
          type="button"
          variant="outline"
        >
          {keepLabel}
        </Button>
        <Button
          {...confirmProps}
          className={WRAPPING_LABEL_CLASS}
          disabled={busy}
          onClick={onConfirm}
          type="button"
          variant="destructive"
        >
          {confirmLabel}
        </Button>
      </div>
    </InsetBlock>
  );
}

export { InlineConfirm };

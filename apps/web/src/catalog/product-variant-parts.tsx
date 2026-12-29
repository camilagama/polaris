import {
  createContext,
  type Dispatch,
  type FocusEvent,
  type FormEvent,
  type ReactNode,
  type Ref,
  type RefObject,
  type SetStateAction,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { withoutRetryAsk } from "@/lib/retry-notice";
import { cn } from "@/lib/utils";
import { Button } from "@/ui/button";
import { FieldError } from "@/ui/field";
import { ResultAlert } from "@/ui/result-notice";
import { SUPPORT_CLASS } from "@/ui/title-class";
import { connectionControlProps } from "../app-shell/connection-required-notice";
import { useFocusTitleWhenGone } from "../lib/use-focus-title-when-gone";
import type { VariantFieldName } from "./kept-variant-fields";
import {
  controlPressed,
  restoreCommandFocus,
} from "./public-catalog-command-focus";

/* The two sections of the variants panel that save one value per variant (the SKU and the list price) draw the
   same three things: a block with a title and a sentence, a form of one field per variant with the one button
   that saves the section, and the line that says how the save went. */

/**
 * How a send of a section ended: saved, refused, or with no answer (`said` is what the section says of it). A refusal
 * answers no earlier send; it only takes the place of what was said of it.
 */
type SendEnd = "refused" | "saved" | { said: string };

export type NoteSend = (
  productId: string,
  send: VariantFieldName,
  end: SendEnd
) => void;

const SendNoteContext = createContext<NoteSend>(() => undefined);
export const SendNoteScope = SendNoteContext.Provider;
export const useNoteSend = () => useContext(SendNoteContext);

/** The line over the footer of the product dialog that says, without a connection, why its buttons are off. */
export const PRODUCT_OFFLINE_REASON_ID = "product-dialog-offline-reason";

/** The submit of a form of the variants: without a connection neither its button nor Enter in a field sends. */
export function useOnlineSubmit(
  online: boolean,
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
) {
  return useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (online) {
        onSubmit(event);
      }
    },
    [online, onSubmit]
  );
}

interface VariantSectionProps {
  children: ReactNode;
  /** One sentence. */
  help: string;
  id: string;
  title: string;
  /** The title takes the focus when the control that held it leaves the section. */
  titleRef?: Ref<HTMLHeadingElement>;
}

export function VariantSection({
  children,
  help,
  id,
  title,
  titleRef,
}: VariantSectionProps) {
  return (
    <section
      aria-labelledby={`${id}-title`}
      className="grid gap-3 border-border border-t px-(--card-spacing) pt-4"
    >
      <div className="grid gap-0.5">
        <h3
          className="focus-ring rounded-sm text-section"
          id={`${id}-title`}
          ref={titleRef}
          tabIndex={-1}
        >
          {title}
        </h3>
        <p className={cn(SUPPORT_CLASS, "text-pretty")}>{help}</p>
      </div>
      {children}
    </section>
  );
}

interface VariantSaveFormProps {
  /** A value cannot be saved as it is: the button stays reachable, off, and reads the message of that field. */
  blockedBy?: string | undefined;
  buttonLabel: string;
  children: ReactNode;
  disabled: boolean;
  /** Without a connection the button is off, reading the line of the dialog, and nothing is sent. */
  online?: boolean;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}

/**
 * The variants of a section (the fields, one per variant) and the one button that saves what changed in them, at the
 * end of the list: one "Salvar" per section, not one per row. Enter in a field sends the same.
 */
export function VariantSaveForm({
  blockedBy,
  buttonLabel,
  children,
  disabled,
  online = true,
  onSubmit,
}: VariantSaveFormProps) {
  const handleSubmit = useOnlineSubmit(online, onSubmit);
  return (
    <form className="grid gap-3" noValidate onSubmit={handleSubmit}>
      {children}
      <div className="flex justify-end">
        <Button
          aria-describedby={blockedBy}
          aria-disabled={blockedBy === undefined ? undefined : true}
          // after the field's reason: without a connection its line is the one read
          {...connectionControlProps(online, PRODUCT_OFFLINE_REASON_ID)}
          disabled={disabled}
          size="sm"
          type="submit"
          variant="outline"
        >
          {buttonLabel}
        </Button>
      </div>
    </form>
  );
}

interface VariantFieldRowProps {
  children: ReactNode;
  /** The message of the field and the id its `aria-describedby` points to, under the field. */
  error?:
    | { id: string; live?: "assertive" | "polite" | undefined; text: string }
    | undefined;
}

/** One variant: the field (with its label) and, under it, what is wrong with it. */
export function VariantFieldRow({ children, error }: VariantFieldRowProps) {
  return (
    <div className="grid gap-1">
      {children}
      {error ? (
        <FieldError id={error.id} live={error.live}>
          {error.text}
        </FieldError>
      ) : null}
    </div>
  );
}

/** How a save went: `saved` is a status, `error` an alert, `conflict` an alert with the way out. */
export interface VariantSaveOutcome {
  kind: "conflict" | "error" | "saved";
  /** Why the last read the conflict's button asked for failed; it goes when the next one starts. */
  readFailure?: string | undefined;
  text: string;
}

/** The answer of a read of the variants a section asked for: it came, or it did not (`message` is why, `null` when a newer read took its place). */
export type VariantReread =
  | { ok: true }
  | { message: string | null; ok: false };

interface VariantSaveNoticeProps {
  /** The variants are being read again: the way out stays on screen, busy, and keeps the focus. */
  busy?: boolean;
  onBlur?: (event: FocusEvent<HTMLElement>) => void;
  onFocus?: () => void;
  onReload: () => void;
  outcome: VariantSaveOutcome | null;
}

/** How the save went: a conflict is an error with the way out (read the variants again); any other error is an
    alert with text and icon; success is a status. */
export function VariantSaveNotice({
  busy = false,
  onBlur,
  onFocus,
  onReload,
  outcome,
}: VariantSaveNoticeProps) {
  if (!outcome) {
    return null;
  }
  if (outcome.kind === "conflict") {
    return (
      <ResultAlert
        extra={
          outcome.readFailure ? (
            <span>{withoutRetryAsk(outcome.readFailure)}</span>
          ) : null
        }
        stacked={
          <Button
            aria-disabled={busy ? true : undefined}
            onBlur={onBlur}
            onClick={onReload}
            onFocus={onFocus}
            size="sm"
            type="button"
            variant="outline"
          >
            Atualizar variantes
          </Button>
        }
        tone="error"
      >
        {outcome.text}
      </ResultAlert>
    );
  }
  if (outcome.kind === "error") {
    return <FieldError>{outcome.text}</FieldError>;
  }
  return (
    <p className={SUPPORT_CLASS} role="status">
      {outcome.text}
    </p>
  );
}

/**
 * "Atualizar variantes" of a section: one read at a time (a second tap while it runs does nothing), and when the new
 * answer is in, the conflict notice leaves and the focus the button held goes to the title of the section. A read
 * that fails leaves the notice, and the focus, where they are, and says why inside the notice.
 */
export function useSectionReload(
  onReload: () => Promise<VariantReread>,
  outcome: VariantSaveOutcome | null,
  setOutcome: Dispatch<SetStateAction<VariantSaveOutcome | null>>
) {
  const [reloading, setReloading] = useState(false);
  const inFlight = useRef<boolean>(false);
  const focus = useFocusTitleWhenGone<HTMLHeadingElement>(
    outcome?.kind === "conflict"
  );
  const reload = useCallback(async () => {
    if (inFlight.current) {
      return;
    }
    inFlight.current = true;
    setReloading(true);
    const asked: VariantSaveOutcome | null =
      outcome?.kind === "conflict"
        ? { ...outcome, readFailure: undefined }
        : outcome;
    setOutcome(asked);
    const result = await onReload();
    inFlight.current = false;
    setReloading(false);
    if (result.ok) {
      setOutcome((current) => (current?.kind === "conflict" ? null : current));
    } else if (result.message !== null) {
      const { message } = result;
      // only the conflict that asked: a newer one, from a save made meanwhile, has not asked for this read
      setOutcome((current) =>
        current === asked && current?.kind === "conflict"
          ? { ...current, readFailure: message }
          : current
      );
    }
  }, [onReload, outcome, setOutcome]);
  return { focus, reload, reloading };
}

/**
 * The fields and the button of a section are off while its save is in flight, and the browser drops the focus on the
 * body. `remember` keeps the control that had the focus when the save began (the button, or the field Enter was
 * pressed in); once the save is over and the controls are on again, the focus goes back to it, or to the title of the
 * section if it left the page. A person who already went to another control keeps it, and `forget` leaves the focus to
 * whoever asked for it (the field of a refused SKU).
 */
export function useSaveFocus(
  pending: boolean,
  title: RefObject<HTMLHeadingElement | null>
) {
  const pressed = useRef<{ control: HTMLElement | null } | null>(null);
  const remember = useCallback(() => {
    pressed.current = { control: controlPressed() };
  }, []);
  const forget = useCallback(() => {
    pressed.current = null;
  }, []);
  useEffect(() => {
    if (pending || pressed.current === null) {
      return;
    }
    const { control } = pressed.current;
    pressed.current = null;
    restoreCommandFocus(control, title.current);
  }, [pending, title]);
  return useMemo(() => ({ forget, remember }), [forget, remember]);
}

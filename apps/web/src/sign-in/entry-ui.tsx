import { LEGAL_PATHS } from "@polaris/domain/legal/legal-documents";
import CircleAlertIcon from "lucide-react/dist/esm/icons/circle-alert";
import {
  type ChangeEvent,
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
  type RefCallback,
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { describedByIds } from "@/lib/described-by";
import { focusIsLost } from "@/lib/focus";
import { useFocusTitleWhenGone } from "@/lib/use-focus-title-when-gone";
import { useMinWidth } from "@/lib/use-min-width";
import { cn } from "@/lib/utils";
import { Alert, AlertDescription } from "@/ui/alert";
import { Block } from "@/ui/block";
import { Button } from "@/ui/button";
import { Field, FieldError, FieldLabel } from "@/ui/field";
import { InputGroup, InputGroupInput } from "@/ui/input-group";
import { LinkButton } from "@/ui/link-button";
import { Brand } from "@/ui/logo";
import { NewTabHint } from "@/ui/new-tab-hint";
import { ResultAlert } from "@/ui/result-notice";
import { SkeletonArt } from "@/ui/skeleton-art";
import { H1_CLASS, SUPPORT_CLASS } from "@/ui/title-class";
import {
  INLINE_TEXT_LINK_CLASS,
  TEXT_LINK_CLASS,
  TextLink,
} from "@/ui/text-link";
import { mailtoHref, SUPPORT_EMAIL } from "../lib/support-contact";
import { useChallengeRetry } from "./challenge-retry";
import {
  ENTRY_ART_MIN_WIDTH,
  type EntryArtFocus,
  pictureSources,
  useEntryArt,
} from "./entry-art";
import { useEntryMethods } from "./entry-methods";
import {
  emailEnter,
  openAfterEmail,
  openAfterPassword,
} from "./entry-progressive";
import { PasswordRevealButton } from "./password-reveal-button";
import {
  BACK_TO_SIGN_IN,
  CHALLENGE_BLOCKED,
  CHALLENGE_CHECKING,
  CHALLENGE_INTERACTIVE,
  OR_SEPARATOR,
  PAGE_LOADING,
  PAGE_UNAVAILABLE,
  TRY_AGAIN,
  TRYING_AGAIN,
} from "./password-texts";
import {
  ENTRY_ART_PHRASE,
  GOOGLE_BUTTON,
  GOOGLE_BUTTON_PENDING,
  PRIVACY_LINK,
  TERMS_LINK,
} from "./sign-in-texts";
import type { Challenge } from "./turnstile";

/*
 * The pieces of the entry pages in the interface v5.2 (ADR 0103; design v5.2: Google first, the password
 * after the e-mail): `/entrar`, `/criar-conta`, "Confirme seu e-mail", `/confirmar-email`, `/esqueci-a-senha`,
 * `/redefinir-senha` and `/desbloquear`. "Trocar senha" inside the app uses the same fields and notices.
 */

const TEXT_LINK = `${TEXT_LINK_CLASS} relative`;
/** A link inside a line of running text: no area of its own, which would cover the line above and below
   (WCAG 2.5.8 exempts it from the size), and in one piece, so its box never spans two lines. */
export const INLINE_LINK = `${INLINE_TEXT_LINK_CLASS} whitespace-nowrap`;

const EMAIL_WORD = /(e-mail)/i;

/** "e-mail" in a title is one word: at 360 px it never breaks into "e-" and "mail" (the text itself is unchanged). */
function withoutBreakInEmail(title: string): ReactNode {
  return title.split(EMAIL_WORD).map((part, index) =>
    index % 2 === 1 ? (
      <span className="whitespace-nowrap" key={index}>
        {part}
      </span>
    ) : (
      part
    )
  );
}

/** The two legal pages open in another tab, so a half-done form is not lost (L1 of the legal pages). */
function LegalLinks() {
  return (
    <p className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-support">
      <a
        className={TEXT_LINK}
        href={LEGAL_PATHS.terms}
        rel="noopener noreferrer"
        target="_blank"
      >
        {TERMS_LINK}
        <NewTabHint />
      </a>
      <a
        className={TEXT_LINK}
        href={LEGAL_PATHS.privacy}
        rel="noopener noreferrer"
        target="_blank"
      >
        {PRIVACY_LINK}
        <NewTabHint />
      </a>
    </p>
  );
}

/** "Precisa de ajuda? Escreva para {endereço}." under the card; no promise of when it is answered. */
function HelpLine() {
  return (
    <p className={cn("text-center", SUPPORT_CLASS)}>
      Precisa de ajuda? Escreva para{" "}
      <TextLink
        aria-label={`Escrever para o suporte: ${SUPPORT_EMAIL}`}
        className="block select-text break-words"
        href={mailtoHref(SUPPORT_EMAIL)}
      >
        {SUPPORT_EMAIL}
      </TextLink>
    </p>
  );
}

/** The width of the card: the entry (380 px), the wide one (420 px, the acceptance) and the reading column of a legal text. */
export type EntryWidth = "narrow" | "reading" | "wide";

/* The two-half screens sit in the middle of the window from 760 px. 27.25rem is the height of the first state of
   `/entrar` (card, help line and legal links), one for all of them and not the live height of the card: the top is
   known at the first paint and a card that grows, grows down only. */
const SPLIT_TOP = "md:pt-[max(2rem,(100dvh-27.25rem)/2)]";

const ENTRY_WIDTH: Record<EntryWidth, string> = {
  narrow: "max-w-[23.75rem]",
  // 68 characters of the body text (14 px) and the two paddings of the card
  reading: "max-w-[calc(68ch+3rem)]",
  wide: "max-w-form",
};

/** The framing the Admin chose for a picture, as the `object-position` of the panel (from 2:3 to 6:5 it crops). */
const ART_FOCUS: Record<EntryArtFocus, string> = {
  bottom: "object-bottom",
  center: "object-center",
  left: "object-left",
  right: "object-right",
  top: "object-top",
};

/**
 * The right half from 1024 px (S-50): a rounded panel 12 px inside its half, with a 1 px ring of `--border`. With a
 * picture of the Admin, the picture of the day fills it, with no phrase on it; without one, or with any failure, the
 * drawing of the Início and one line about the product, in its middle. Until that is decided the panel is empty: it
 * has its whole size from the start, so nothing moves when either comes in, by opacity (at once with reduced
 * motion). Decoration only: out of the accessibility tree and of the tab order, no link. Under 1024 px it is
 * `display: none`, asks for nothing and the page is a single column.
 */
function EntryArt() {
  const wide = useMinWidth(ENTRY_ART_MIN_WIDTH);
  const { imageRef, state } = useEntryArt(wide);
  const picture =
    state.kind === "loading" || state.kind === "shown" ? state.picture : null;
  const reserve = state.kind === "reserve";
  return (
    <div
      aria-hidden="true"
      className="hidden overflow-hidden rounded-xl bg-sidebar lg:sticky lg:top-3 lg:m-3 lg:flex lg:h-[calc(100dvh-1.5rem)] lg:flex-col lg:items-center lg:justify-center lg:gap-6 lg:px-12 lg:py-6"
      data-art-state={state.kind}
      data-entry-art=""
    >
      {picture ? (
        <div
          className={cn(
            "absolute inset-0 motion-full:transition-opacity motion-full:duration-(--duration-panel) ease-(--ease-soft)",
            state.kind === "shown" ? "opacity-100" : "opacity-0"
          )}
        >
          <img
            alt=""
            className={cn("size-full object-cover", ART_FOCUS[picture.focus])}
            decoding="async"
            fetchPriority="low"
            height={picture.large.height}
            ref={imageRef}
            width={picture.large.width}
            {...pictureSources(picture)}
          />
        </div>
      ) : null}
      {reserve ? (
        <>
          <SkeletonArt
            className="min-h-0 max-w-md motion-full:animate-rise"
            kind="home"
          />
          <p className="max-w-sm motion-full:animate-rise text-balance text-center text-foreground text-section">
            {ENTRY_ART_PHRASE}
          </p>
        </>
      ) : null}
      {/* after the picture, so it is drawn over it */}
      <span className="pointer-events-none absolute inset-0 rounded-xl ring-1 ring-border ring-inset" />
    </div>
  );
}

/**
 * The page of `/entrar` and `/criar-conta`, and of the screens that stand outside the app shell like them (the
 * first access, the acceptance, the legal texts): one card with the brand and the title; under the card, the two
 * legal links. Its columns are flex and not grid: an empty part that stays in the tree (a live region,
 * the closed password) gives back the gap with `-mb-4`, which a grid track ignores. From 1024 px the entry card
 * (`narrow`) is the left half and the right half is the drawing of the product.
 */
export function EntryScreen({
  brandHref,
  children,
  halves,
  help = false,
  legalLinks = true,
  settling = false,
  support,
  title,
  titleRef,
  width = "narrow",
}: {
  /** A page that is public to every visitor, signed in or not, takes the brand back to the start. */
  brandHref?: string;
  children: ReactNode;
  /** The right half with the drawing, from 1024 px: on by default for the entry card, off for a page that stays one column. */
  halves?: boolean;
  /** The line "Precisa de ajuda?" with the address of the support: the sign-in, the first access, the sign-up and the password screens (forgot, confirm the e-mail, reset). */
  help?: boolean;
  /** Without them (the legal texts, which are the pages they point to). */
  legalLinks?: boolean;
  /**
   * The card does not have its final content yet (the check of the session): the lines under it wait, so they appear
   * once in their place instead of being pushed down when the card grows.
   */
  settling?: boolean;
  /** The one line under the title, when the screen has one. */
  support?: string | undefined;
  title: string;
  /** The title takes the focus when the screen sends it there (a read that replaces the control that had it). */
  titleRef?: Ref<HTMLHeadingElement> | undefined;
  width?: EntryWidth;
}) {
  const reading = width === "reading";
  const split = halves ?? width === "narrow";
  return (
    <div
      className={cn(
        "min-h-dvh bg-background",
        split && "lg:grid lg:grid-cols-2"
      )}
    >
      {/* the top comes from the window alone, never from the content: a card that grows while it reads (the check of
          the session, the text of the terms) grows down only, and what is in it stays where it was */}
      <main
        className={cn(
          "flex min-h-dvh flex-col px-(--gutter) py-8",
          split && SPLIT_TOP,
          !(split || reading) && "md:pt-24"
        )}
        id="conteudo"
      >
        <div
          className={cn(
            "mx-auto flex w-full min-w-0 flex-1 flex-col",
            ENTRY_WIDTH[width]
          )}
        >
          <Block className="motion-full:animate-rise" variant="plain">
            <div className="flex flex-col gap-4 py-1">
              <Brand
                className={cn(split && "self-center")}
                href={brandHref}
                variant="large"
              />
              <div className="mt-2 grid gap-1">
                <h1
                  className={cn("text-balance", H1_CLASS)}
                  {...(titleRef ? { ref: titleRef, tabIndex: -1 } : {})}
                >
                  {withoutBreakInEmail(title)}
                </h1>
                {support ? (
                  <p className={cn("text-pretty", SUPPORT_CLASS)}>{support}</p>
                ) : null}
              </div>
              {children}
            </div>
          </Block>
          {(help || legalLinks) && !settling ? (
            <div className="mt-6 flex flex-col gap-4 touch:gap-7">
              {help ? <HelpLine /> : null}
              {legalLinks ? <LegalLinks /> : null}
            </div>
          ) : null}
        </div>
      </main>
      {split ? <EntryArt /> : null}
    </div>
  );
}

/** An error of the page: announced, focused when it appears (AC-13), with an icon so it is not only a color. */
export function EntryAlert({
  children,
  focus = true,
  id,
}: {
  children: ReactNode;
  focus?: boolean;
  /** So a field can name the alert in `aria-describedby`. */
  id?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focus) {
      ref.current?.focus();
    }
  }, [focus]);
  return (
    <Alert
      className="motion-full:animate-rise outline-none"
      id={id}
      ref={ref}
      tabIndex={-1}
      variant="destructive"
    >
      <CircleAlertIcon aria-hidden="true" />
      <AlertDescription className="text-pretty">{children}</AlertDescription>
    </Alert>
  );
}

/** An instruction, not a failure (the page was opened without its link): announced and focused, in neutral colors. */
export function EntryNotice({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  return (
    <Alert
      className="focus-ring motion-full:animate-rise bg-muted/60 text-foreground"
      ref={ref}
      tabIndex={-1}
    >
      <AlertDescription className="text-foreground">
        {children}
      </AlertDescription>
    </Alert>
  );
}

/** A result that went well, announced and focused (inline, never a toast: the person has to read it and act). */
export function EntrySuccess({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  return (
    <ResultAlert className="motion-full:animate-rise" ref={ref} tone="success">
      {children}
    </ResultAlert>
  );
}

/**
 * A link that looks like the main action: a whole page load, so the policy of the page it opens comes with it.
 */
export function EntryLinkButton({
  children,
  href,
}: {
  children: ReactNode;
  href: string;
}) {
  return (
    <LinkButton className="w-full" href={href} size="xl">
      {children}
    </LinkButton>
  );
}

/** "Voltar para a entrada", the way out of every page of this family that is not `/entrar`. */
export function BackToSignIn() {
  return (
    <p className="mt-2 flex text-sm">
      <a className={TEXT_LINK} href="/entrar">
        {BACK_TO_SIGN_IN}
      </a>
    </p>
  );
}

/** "Tentar novamente" under an alert of the page: an outline button, since the alert is what the person must read. */
export function EntryRetry({
  onBlur,
  onClick,
  onFocus,
}: {
  onBlur?: (event: FocusEvent<HTMLElement>) => void;
  onClick: () => void;
  onFocus?: () => void;
}) {
  return (
    <Button
      className="w-full"
      onBlur={onBlur}
      onClick={onClick}
      onFocus={onFocus}
      size="lg"
      type="button"
      variant="outline"
    >
      {TRY_AGAIN}
    </Button>
  );
}

/** A line that says what is going on (`role="status"`): "Entrando…", "Carregando…". */
export function EntryStatus({
  children,
  id,
}: {
  children: ReactNode;
  id?: string;
}) {
  return (
    <p className="text-muted-foreground text-sm" id={id} role="status">
      {children}
    </p>
  );
}

/** The Google "G" in its own colors, inline (the CSP opens no `img-src` for it), on a light chip. */
function GoogleMark() {
  return (
    <span
      aria-hidden="true"
      className="grid size-5 shrink-0 place-items-center rounded-full bg-(--google-chip)"
    >
      <svg
        aria-hidden="true"
        className="size-3.5"
        focusable="false"
        viewBox="0 0 48 48"
      >
        <path
          className="fill-(--google-yellow)"
          d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.3 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 8 3.1l5.7-5.7C34 6.1 29.3 4 24 4 13 4 4 13 4 24s9 20 20 20 20-9 20-20c0-1.3-.1-2.4-.4-3.5z"
        />
        <path
          className="fill-(--google-red)"
          d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 8 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"
        />
        <path
          className="fill-(--google-green)"
          d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"
        />
        <path
          className="fill-(--google-blue)"
          d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"
        />
      </svg>
    </span>
  );
}

/**
 * "Continuar com o Google": the only ink button of the first state of `/entrar` and `/criar-conta` (v5.2). While
 * the start runs it says "Abrindo o Google…" and takes no second click (AC-3). `outline` once the password opens
 * under it: "Entrar" is then the card's one ink button.
 */
export function GoogleButton({
  disabled,
  offBy,
  onClick,
  outline = false,
  pending,
}: {
  disabled: boolean;
  /** The id of the notice that says why the button is off for now (no connection): `aria-disabled`, not `disabled`. */
  offBy?: string | undefined;
  onClick: () => void;
  outline?: boolean;
  pending: boolean;
}) {
  return (
    <Button
      aria-busy={pending || undefined}
      aria-describedby={offBy}
      aria-disabled={offBy !== undefined || undefined}
      className={cn("w-full", pending && "disabled:opacity-70")}
      disabled={disabled || pending}
      onClick={offBy === undefined ? onClick : undefined}
      size="xl"
      type="button"
      variant={outline ? "outline" : "default"}
    >
      <GoogleMark />
      {pending ? GOOGLE_BUTTON_PENDING : GOOGLE_BUTTON}
    </Button>
  );
}

/**
 * The connection, before the first button of the screen. Always mounted, so a screen reader announces the change
 * when the connection goes or returns.
 */
export function EntryConnectionNotice({
  back,
  id,
  offline,
}: {
  /** What the return says, where the screen says it. */
  back?: string | null;
  /** So the buttons that are off can name the notice in `aria-describedby`. */
  id?: string;
  /** The sentence while there is no connection; null with it. */
  offline: string | null;
}) {
  return (
    // empty, it gives back the gap of the column
    <div className="grid empty:-mb-4" role="status">
      {offline ? (
        // the region around it is the live one: the alert itself is no second status
        <ResultAlert announce={false} id={id} tone="offline">
          {offline}
        </ResultAlert>
      ) : null}
      {back ? <p className="text-sm">{back}</p> : null}
    </div>
  );
}

/** "ou" between the Google way and the e-mail way; a drawing, not a word to read. */
export function OrSeparator() {
  return (
    <p
      aria-hidden="true"
      className={cn("flex items-center gap-3", SUPPORT_CLASS)}
    >
      <span className="h-px flex-1 bg-border" />
      {OR_SEPARATOR}
      <span className="h-px flex-1 bg-border" />
    </p>
  );
}

interface FieldProps {
  autoComplete: string;
  /** The id of an alert of the form that is about this field too (the wrong credentials name both fields). */
  describedById?: string | undefined;
  disabled?: boolean;
  error: string | null;
  fieldRef?: Ref<HTMLInputElement>;
  id: string;
  label: string;
  name: string;
  onChange: (value: string) => void;
  value: string;
}

/** The e-mail field: the attributes a password manager and a phone keyboard need (V6). */
export function EmailInput({
  autoComplete,
  describedById,
  disabled,
  error,
  fieldRef,
  id,
  label,
  name,
  onChange,
  onKeyDown,
  value,
}: FieldProps & {
  onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void;
}) {
  const handleChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => onChange(event.target.value),
    [onChange]
  );
  return (
    <Field data-invalid={error !== null || undefined}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <InputGroup>
        <InputGroupInput
          aria-describedby={describedByIds(
            error !== null && `${id}-error`,
            describedById
          )}
          aria-invalid={error !== null || undefined}
          autoCapitalize="none"
          autoComplete={autoComplete}
          autoCorrect="off"
          disabled={disabled}
          id={id}
          inputMode="email"
          name={name}
          onChange={handleChange}
          onKeyDown={onKeyDown}
          ref={fieldRef}
          spellCheck={false}
          type="email"
          value={value}
        />
      </InputGroup>
      {error ? <FieldError id={`${id}-error`}>{error}</FieldError> : null}
    </Field>
  );
}

/**
 * A password field with "Mostrar" / "Ocultar" (AC-72): a short button whose name says what it will do ("Mostrar
 * senha", "Ocultar senha"); pasting is never blocked. `visible` is owned by the form, which hides the password
 * again on every submit. A new password has its own field, with the rules (`new-password-field.tsx`).
 */
export function PasswordInput({
  autoComplete,
  describedById,
  error,
  fieldRef,
  id,
  label,
  labelAction,
  name,
  onChange,
  onToggle,
  value,
  visible,
}: FieldProps & {
  /** Drawn at the end of the label's line but placed after the field in the DOM, so Tab goes e-mail, password, then it. */
  labelAction?: ReactNode;
  onToggle: () => void;
  visible: boolean;
}) {
  const handleChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => onChange(event.target.value),
    [onChange]
  );
  return (
    <Field
      className={labelAction ? "relative" : undefined}
      data-invalid={error !== null || undefined}
    >
      <FieldLabel
        className={labelAction ? "min-h-8 items-center" : undefined}
        htmlFor={id}
      >
        {label}
      </FieldLabel>
      <InputGroup>
        <InputGroupInput
          aria-describedby={describedByIds(
            error !== null && `${id}-error`,
            describedById
          )}
          aria-invalid={error !== null || undefined}
          autoCapitalize="none"
          autoComplete={autoComplete}
          autoCorrect="off"
          id={id}
          name={name}
          onChange={handleChange}
          ref={fieldRef}
          spellCheck={false}
          type={visible ? "text" : "password"}
          value={value}
        />
        <PasswordRevealButton
          controls={id}
          onToggle={onToggle}
          visible={visible}
        />
      </InputGroup>
      {error ? <FieldError id={`${id}-error`}>{error}</FieldError> : null}
      {labelAction ? (
        <div className="absolute top-0 right-0 flex h-8 items-center justify-end">
          {labelAction}
        </div>
      ) : null}
    </Field>
  );
}

/** Show/hide of a password, hidden again on every submit (AC-72). */
export function useReveal(): [boolean, () => void, () => void] {
  const [visible, setVisible] = useState(false);
  const toggle = useCallback(() => setVisible((shown) => !shown), []);
  const hide = useCallback(() => setVisible(false), []);
  return [visible, toggle, hide];
}

const OPEN_MS = 220;

/**
 * The part of the form that opens after the e-mail (v5.2): the password and what comes with it. Closed, it is
 * `visibility: hidden` and zero rows high: out of the Tab order and of the screen reader, but still in the DOM,
 * so a password manager finds the password field (no `display: none`, no `inert`). It opens by height and
 * opacity in 220 ms, and at once with `prefers-reduced-motion`. While closed or moving it clips its content;
 * once open it does not, so the 3 px focus ring is never cut. Closed, `-mb-4` takes back the gap of the column.
 */
export function Progressive({
  children,
  open,
}: {
  children: ReactNode;
  open: boolean;
}) {
  // open and done moving: only then the content is not clipped. A timer and not `transitionend`, which never
  // comes when nothing moves (motion reduced, a hidden tab, a manager filling before the first style)
  const [settled, setSettled] = useState(open);
  useEffect(() => {
    if (!open) {
      setSettled(false);
      return;
    }
    const timer = setTimeout(() => setSettled(true), OPEN_MS + 40);
    return () => clearTimeout(timer);
  }, [open]);
  return (
    <div
      className={cn(
        "grid grid-cols-[minmax(0,1fr)] motion-full:duration-(--duration-panel) ease-(--ease-soft) motion-reduce:transition-none",
        // visible at once when it opens (so Enter can put the focus on the password in the same task); hidden
        // only at the end of the closing
        open
          ? "visible grid-rows-[1fr] opacity-100 motion-full:transition-[grid-template-rows,opacity,margin]"
          : "invisible -mb-4 grid-rows-[0fr] opacity-0 motion-full:transition-[grid-template-rows,opacity,visibility,margin]"
      )}
      data-open={open || undefined}
      data-slot="progressive"
    >
      <div
        className={cn(
          "min-h-0 min-w-0",
          open && settled ? "overflow-visible" : "overflow-hidden"
        )}
      >
        <div className="flex flex-col gap-4">{children}</div>
      </div>
    </div>
  );
}

/**
 * Where the Turnstile widget draws itself, and what the screen says about it (V5): nothing while idle, a line
 * while it checks, a line above it when it asks the person for an action, and with the script blocked an alert
 * and "Tentar novamente", which asks for the script again without reloading what was typed.
 */
export function ChallengeArea({
  alertId,
  blockedText = CHALLENGE_BLOCKED,
  challenge,
  hideBlocked = false,
  retry: canRetry = true,
  titleRef,
}: {
  /** The id of the blocked alert, which `SubmitButton` names in `aria-describedby` (`challengeAlertId`). */
  alertId: string;
  /** What a blocked script says; `/redefinir-senha` sends the person back to the link instead of reloading. */
  blockedText?: string;
  challenge: Challenge;
  /** The block is not said while the connection may be its cause; the widget's box stays where it is. */
  hideBlocked?: boolean;
  /** Without it (`/redefinir-senha`) the alert stands alone: a reload would lose the link. */
  retry?: boolean;
  /** Where the focus goes when `hideBlocked` takes "Tentar novamente" from under it. */
  titleRef?: RefObject<HTMLHeadingElement | null>;
}) {
  const held = useFocusTitleWhenGone<HTMLHeadingElement>(
    !hideBlocked,
    titleRef
  );
  const slotRef = useRef<HTMLDivElement>(null);
  const { retry, retrying } = useChallengeRetry(challenge, slotRef);
  const { state } = challenge;
  return (
    // `contents`: its parts are rows of the form; the idle ones are zero high and give back their gap
    <div className="contents" ref={slotRef}>
      {state === "interactive" ? (
        <p className={SUPPORT_CLASS}>{CHALLENGE_INTERACTIVE}</p>
      ) : null}
      {/* the widget draws itself here (a hidden input and a zero-height box until it asks for the person):
          until then the box gives back the gap of the column */}
      <div
        className={cn(
          "max-w-full overflow-x-auto",
          state === "interactive" ? null : "-mb-4"
        )}
        ref={challenge.containerRef}
      />
      {/* always there, so the line is announced when it comes; empty, it gives back the gap of the column */}
      <p className="text-muted-foreground text-sm empty:-mb-4" role="status">
        {state === "checking" ? CHALLENGE_CHECKING : null}
      </p>
      {!hideBlocked && (state === "blocked" || retrying) ? (
        <>
          <EntryAlert focus={false} id={alertId}>
            {blockedText}
          </EntryAlert>
          {canRetry ? (
            <Button
              aria-disabled={retrying || undefined}
              className="w-full"
              onBlur={held.onBlur}
              onClick={retrying ? undefined : retry}
              onFocus={held.onFocus}
              size="lg"
              type="button"
              variant="outline"
            >
              {retrying ? TRYING_AGAIN : TRY_AGAIN}
            </Button>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

/** The id of the alert of a blocked challenge in the form `formId`: `ChallengeArea` draws it, `SubmitButton` names it. */
export const challengeAlertId = (formId: string) => `${formId}-challenge`;

/**
 * The one button of the form, the width of the card; pending, it says so and takes no second submit. With the
 * challenge script blocked it stays in place but off (`aria-disabled`, not `disabled`: the focus can still reach
 * it and a screen reader reads why, through `aria-describedby` on the alert) and a press does nothing; it goes
 * back to normal when the script loads. Every form with a challenge passes `challenge` and `alertId`, except while
 * that block is hidden (no connection). A pause or the lack of a connection (`offBy`) turns it off the same way,
 * naming its alert; so does `waiting`, with nothing to name.
 */
export function SubmitButton({
  alertId,
  challenge,
  children,
  className,
  disabled = false,
  heldBy,
  offBy,
  pending,
  pendingText,
  ref,
  variant = "default",
  waiting = false,
}: {
  /** With a challenge: the id its blocked alert has (`challengeAlertId`). A form with no challenge passes neither. */
  alertId?: string;
  challenge?: Challenge | undefined;
  children: ReactNode;
  /** Beyond the full width of the card (the phone), e.g. `sm:w-fit`. */
  className?: string;
  disabled?: boolean;
  /** The id of the alert that says why the button is off for now (a pause, no connection): same `aria-disabled` as a blocked challenge. */
  offBy?: string | undefined;
  /**
   * The id of what is still missing in the form (the rules of a new password): off for the pointer, like `offBy`,
   * but Enter (in a field or on the button) still reaches the submit handler, which refuses and flags the field.
   */
  heldBy?: string | undefined;
  pending: boolean;
  pendingText: string;
  ref?: Ref<HTMLButtonElement>;
  /** "outline" where the action is not the point of the screen ("Reenviar e-mail"). */
  variant?: "default" | "outline";
  /** The script of the challenge is being asked for again: off, and still focusable. */
  waiting?: boolean;
}) {
  const blocked = challenge?.state === "blocked";
  const off = blocked || waiting || offBy !== undefined;
  return (
    <Button
      aria-busy={pending || undefined}
      aria-describedby={describedByIds(
        blocked ? alertId : undefined,
        offBy,
        heldBy
      )}
      aria-disabled={off || heldBy !== undefined || undefined}
      className={cn("w-full", className)}
      disabled={disabled || pending}
      onClick={off ? (event) => event.preventDefault() : undefined}
      ref={ref}
      size="xl"
      type="submit"
      variant={variant}
    >
      {pending ? pendingText : children}
    </Button>
  );
}

/**
 * The password pages behind the flag (AC-46), on the interface v5.2: while the methods load, "Carregando…";
 * with the password off, the hook sends the person to `/entrar`; without an answer, the page says so and
 * offers to try again.
 */
export function EntryGate({
  children,
  help = false,
  title,
}: {
  children: (methods: EntryReadyMethods) => ReactNode;
  help?: boolean;
  title: string;
}) {
  const { methods, retry } = useEntryMethods();
  const focus = useFocusTitleWhenGone<HTMLHeadingElement>(
    methods.state === "unavailable"
  );
  const { title: titleRef } = focus;
  const onGateTitle = useRef(false);
  useEffect(() => {
    const enter = (event: Event) => {
      onGateTitle.current = event.target === titleRef.current;
    };
    // a title that is removed under the focus may also blur: by the microtask it is gone, and that is not the person leaving it
    const leave = (event: Event) => {
      const { target } = event;
      if (target !== titleRef.current) {
        return;
      }
      queueMicrotask(() => {
        if (target instanceof Node && target.isConnected) {
          onGateTitle.current = false;
        }
      });
    };
    document.addEventListener("focusin", enter);
    document.addEventListener("focusout", leave);
    return () => {
      document.removeEventListener("focusin", enter);
      document.removeEventListener("focusout", leave);
    };
  }, [titleRef]);
  const ready = methods.state === "ready";
  // the screen that comes in may be another tree, so the title that held the focus is gone: its own title takes it,
  // unless that screen already put the focus somewhere (child effects run before this one)
  useEffect(() => {
    if (!(ready && onGateTitle.current)) {
      return;
    }
    onGateTitle.current = false;
    if (focusIsLost()) {
      titleRef.current?.focus({ preventScroll: true });
    }
  }, [ready, titleRef]);
  if (methods.state === "ready") {
    return <>{children({ ...methods, titleRef })}</>;
  }
  // the password is off: the hook is already sending the person to `/entrar`
  if (methods.state === "off") {
    return null;
  }
  return (
    <EntryScreen help={help} title={title} titleRef={titleRef}>
      {methods.state === "loading" ? (
        <EntryStatus>{PAGE_LOADING}</EntryStatus>
      ) : (
        <>
          <EntryAlert>{PAGE_UNAVAILABLE}</EntryAlert>
          <EntryRetry
            onBlur={focus.onBlur}
            onClick={retry}
            onFocus={focus.onFocus}
          />
        </>
      )}
    </EntryScreen>
  );
}

/** What the gate hands to the screen that replaces it; the screen passes `titleRef` to its first `EntryScreen`. */
export interface EntryReadyMethods {
  google: boolean;
  siteKey: string | null;
  titleRef: RefObject<HTMLHeadingElement | null>;
}

/** One title element for two owners: the gate's hand-off and the screen's own retry focus. */
export function useMergedTitleRef(
  first: RefObject<HTMLHeadingElement | null>,
  second: RefObject<HTMLHeadingElement | null> | undefined
): RefCallback<HTMLHeadingElement> {
  return useCallback(
    (node: HTMLHeadingElement | null) => {
      first.current = node;
      if (second) {
        second.current = node;
      }
    },
    [first, second]
  );
}

/**
 * The e-mail that opens the password (v5.2), on top of `entry-progressive.ts`: the region follows what is
 * typed in both fields, opening never moves the focus, and Enter in the e-mail while the region is closed takes
 * the focus to the password (a complete address) or says the address is incomplete. With the region open,
 * Enter submits the form as usual.
 */
export function useProgressive(
  passwordRef: RefObject<HTMLInputElement | null>,
  /** While a submit runs the region stays open: the challenge may be asking the person inside it. */
  pending: boolean
) {
  const [open, setOpen] = useState(false);
  const followEmail = useCallback(
    (value: string) =>
      setOpen((current) => pending || openAfterEmail(current, value)),
    [pending]
  );
  const followPassword = useCallback(
    (value: string) => setOpen((current) => openAfterPassword(current, value)),
    []
  );
  const emailKeyDown = useCallback(
    (
      event: KeyboardEvent<HTMLInputElement>,
      onIncomplete: (value: string) => void
    ) => {
      if (event.key !== "Enter" || open) {
        return;
      }
      // no button yet: Enter has nothing to submit
      event.preventDefault();
      const { value } = event.currentTarget;
      if (emailEnter(value) === "incomplete") {
        onIncomplete(value);
        return;
      }
      // the region must be visible before the password can take the focus
      flushSync(() => setOpen(true));
      passwordRef.current?.focus({ preventScroll: true });
    },
    [open, passwordRef]
  );
  return { emailKeyDown, followEmail, followPassword, open };
}

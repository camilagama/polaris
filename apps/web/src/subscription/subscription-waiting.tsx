import { type RefObject, useEffect, useRef, useState } from "react";
import { useFocusTitleWhenGone } from "@/lib/use-focus-title-when-gone";
import { cn } from "@/lib/utils";
import { Badge } from "@/ui/badge";
import { Block } from "@/ui/block";
import { Button, buttonVariants, WRAPPING_LINK_CLASS } from "@/ui/button";
import { CopyButton, type CopyResult } from "@/ui/copy-button";
import { Field, FieldDescription, FieldLabel } from "@/ui/field";
import { Input } from "@/ui/input";
import { NewTabHint } from "@/ui/new-tab-hint";
import { H2_CLASS, SUPPORT_CLASS } from "@/ui/title-class";
import { PIX_TITLE_ID, WRAPS } from "./subscription-parts";

const UNCONFIRMED_LINE =
  "Ainda não recebemos a confirmação. Ela pode demorar alguns minutos.";

/** Marks what waits for the provider's fact: the focus inside it is what the grant of the plan takes from the page. */
export const WAITING_MARK = { "data-provider-waiting": "" } as const;

/**
 * Whether the focus sits inside what waits for the provider. Kept by the focus events of the document, because the
 * waiting leaves the page in the same render that grants the plan, and by then the focus is already on the body: the
 * body from before and the body after the removal look the same. A blur that is only the window losing the focus, or
 * the control going off under it, is not the person leaving it.
 */
export function useFocusHeldWhileWaiting(): RefObject<boolean> {
  const held = useRef(false);
  useEffect(() => {
    const onFocusIn = (event: FocusEvent) => {
      held.current =
        event.target instanceof Element &&
        event.target.closest("[data-provider-waiting]") !== null;
    };
    const onFocusOut = (event: FocusEvent) => {
      const { target } = event;
      if (
        target instanceof Element &&
        target.isConnected &&
        !target.matches(":disabled") &&
        document.activeElement !== target
      ) {
        held.current = false;
      }
    };
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("focusout", onFocusOut);
    return () => {
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("focusout", onFocusOut);
    };
  }, []);
  return held;
}

/** The Pix authorization just made: the "copia e cola" and Woovi's page, when it gave one (no QR, R-4). */
export interface PixHandoff {
  emv: string;
  url: string | null;
}

function PageLink({ className, url }: { className: string; url: string }) {
  return (
    <a
      className={className}
      href={url}
      rel="noopener noreferrer"
      target="_blank"
    >
      Abrir a página de pagamento
      <NewTabHint />
    </a>
  );
}

/**
 * Waiting for the bank's approval (AS-16): the code with "Copiar" and the page of Woovi. On the phone the code comes
 * first and the page is the second button; on the desktop the page, which shows the QR, is the main one. Making the
 * code does not start the trial: the screen reads the plan again until the approval arrives.
 */
export function PixWaiting({
  handoff,
  onChooseAgain,
  waitedOut,
  onReread,
}: {
  handoff: PixHandoff;
  onChooseAgain: () => void;
  onReread: () => void;
  waitedOut: boolean;
}) {
  const [copied, setCopied] = useState<CopyResult | null>(null);
  const code = (
    <Field className="order-1 md:order-2">
      <FieldLabel htmlFor="subscription-pix-code">
        Código Pix (copia e cola)
      </FieldLabel>
      <div className="flex gap-2">
        <Input
          aria-describedby="subscription-pix-code-hint"
          className="min-w-0 flex-1"
          id="subscription-pix-code"
          readOnly
          value={handoff.emv}
        />
        <CopyButton onResult={setCopied} size="field" text={handoff.emv} />
      </div>
      <FieldDescription id="subscription-pix-code-hint">
        No app do banco: Pix › Pix Automático › colar o código.
      </FieldDescription>
      <p className="m-0 text-support" role="status">
        {copied === "copied" ? "Código copiado." : null}
        {copied === "failed"
          ? "Não foi possível copiar. Selecione o código e copie."
          : null}
      </p>
    </Field>
  );
  return (
    <div
      className="grid grid-cols-1 gap-3 border-t pt-(--card-spacing)"
      {...WAITING_MARK}
    >
      <div className="flex flex-wrap items-center gap-2">
        {/* the margin keeps the ring below the header of the app when the page scrolls to this title */}
        <h3
          className={cn("focus-ring m-0 scroll-mt-4", H2_CLASS)}
          id={PIX_TITLE_ID}
        >
          Pix Automático
        </h3>
        <Badge variant="warning" wrap>
          Aguardando a aprovação no app do banco
        </Badge>
      </div>
      <p className={cn(SUPPORT_CLASS, "m-0")}>
        Autorize uma vez. O teste começa quando o banco confirmar; gerar o
        código não inicia o teste.
      </p>
      <div className="grid grid-cols-1 gap-3">
        {code}
        {handoff.url ? (
          <div className="order-2 grid justify-items-start gap-1 md:order-1">
            <PageLink
              className={cn(
                buttonVariants({ variant: "outline" }),
                WRAPS,
                "md:hidden"
              )}
              url={handoff.url}
            />
            <PageLink
              className={cn(
                buttonVariants({ variant: "default" }),
                WRAPS,
                "hidden md:inline-flex"
              )}
              url={handoff.url}
            />
            <p className={cn(SUPPORT_CLASS, "m-0")}>
              A página mostra o QR para ler com o celular. No celular, use o
              código.
            </p>
          </div>
        ) : null}
      </div>
      <WaitingLine
        onReread={onReread}
        text="Esta tela atualiza sozinha quando o banco aprovar."
        waitedOut={waitedOut}
      />
      <div>
        <Button
          className={cn(WRAPPING_LINK_CLASS, "-ml-1.25 px-1")}
          onClick={onChooseAgain}
          size="sm"
          type="button"
          variant="ghost"
        >
          Escolher outra forma de pagamento
        </Button>
      </div>
    </div>
  );
}

/**
 * The screen reads the plan again by itself for 2 minutes; after that it says so and offers "Atualizar" (T-1). Never
 * a promise of time. The live region is always in the tree and only its text changes, so a screen reader says the
 * new sentence; the button stays outside it. "Atualizar" takes itself off the page: the focus goes to the sentence
 * that stays (or to `focusRef`, the line that leads the card's confirmation), unless the person already moved on.
 * An empty `text` leaves the region out of the layout until the sentence of the wait comes.
 */
export function WaitingLine({
  focusRef,
  onReread,
  text,
  waitedOut,
}: {
  focusRef?: RefObject<HTMLParagraphElement | null>;
  onReread: () => void;
  text: string;
  waitedOut: boolean;
}) {
  const focus = useFocusTitleWhenGone<HTMLParagraphElement>(
    waitedOut,
    focusRef
  );
  const sentence = waitedOut ? UNCONFIRMED_LINE : text;
  return (
    <div
      className={cn(
        "grid justify-items-start gap-2",
        sentence === "" && "sr-only"
      )}
    >
      <p
        className={cn(SUPPORT_CLASS, "m-0")}
        ref={focusRef ? undefined : focus.title}
        role="status"
        tabIndex={focusRef ? undefined : -1}
      >
        {sentence}
      </p>
      {waitedOut ? (
        <Button
          onBlur={focus.onBlur}
          onClick={onReread}
          onFocus={focus.onFocus}
          size="sm"
          type="button"
          variant="outline"
        >
          Atualizar
        </Button>
      ) : null}
    </div>
  );
}

/**
 * Back from the card's page with success: the fact of the provider is on its way (AS-15). It comes above the plan's
 * card, which stays under it with its title; "Atualizar" only after the 2 min of reading by itself.
 */
export function CardConfirming({
  onReread,
  waitedOut,
}: {
  onReread: () => void;
  waitedOut: boolean;
}) {
  const lead = useRef<HTMLParagraphElement>(null);
  return (
    <Block variant="plain" {...WAITING_MARK}>
      <div className="grid gap-2">
        <p className="m-0 font-medium" ref={lead} role="status" tabIndex={-1}>
          Confirmando o pagamento…
        </p>
        <p className={cn(SUPPORT_CLASS, "m-0")}>
          Se demorar, pode fechar: avisamos por e-mail quando confirmar.
        </p>
        <WaitingLine
          focusRef={lead}
          onReread={onReread}
          text=""
          waitedOut={waitedOut}
        />
      </div>
    </Block>
  );
}

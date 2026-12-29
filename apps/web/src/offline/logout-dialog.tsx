import {
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { closedStorePath } from "@/lib/closed-store-path";
import { countText, pluralWord } from "@/lib/count-text";
import { escapeKeeps } from "@/lib/escape-keeps";
import { SUPPORT_EMAIL } from "@/lib/support-contact";
import { Block } from "@/ui/block";
import { Button } from "@/ui/button";
import { ResultAlert } from "@/ui/result-notice";
import { TextLink } from "@/ui/text-link";
import { useStepClicks } from "@/ui/use-step-clicks";
import { SUBSCRIPTION_HREF } from "../app-shell/navigation-model";
import { DEVICE_CLOSED_LINK } from "../organization/closed-store-model";
import type {
  BlockedWorkspace,
  LogoutBlockReason,
  LogoutUnsent,
} from "./logout-guard";

/**
 * What the person sees when logging out would lose work (plan PR59). It never
 * ends the session itself and has no "log out anyway": the ways out are to send
 * the queue (try again, only where some row can be sent from here), to look at
 * what the Polaris refused, to stay signed in,
 * or to discard the queued changes on purpose, in two steps that say what
 * will be lost.
 *
 * It is a panel in the page (`alertdialog`), not a modal: the Base UI Dialog would add about 6 KB to the precache,
 * past the budget of the shell, and the panel is what the person already sees under "Sair".
 */
export interface LogoutDialogProps {
  blocked: readonly BlockedWorkspace[];
  busy?: boolean;
  errorMessage?: string | null;
  onCancel: () => void;
  onDiscard: () => void;
  onRetry: () => void;
  /** Left out where the person already is on the page of attention: the button would go nowhere. */
  onShowAttention?: (() => void) | undefined;
}

const REASON_TEXT: Record<LogoutBlockReason, string> = {
  offline:
    "Não foi possível enviar: sem conexão com o Polaris. Conecte-se e tente novamente.",
  refused:
    "O Polaris recusou alterações. Elas precisam de uma decisão sua antes de sair.",
  still_pending:
    "Ainda há alterações esperando na fila. Tente enviar novamente.",
};

const CLOSED_TEXT =
  "Esta loja foi encerrada: o que ficou neste aparelho não será enviado sozinho.";
const PLAN_TEXT =
  "Usar sem conexão faz parte do plano Pro, por isso o envio está parado.";

const UNSENT_TEXT: Record<LogoutUnsent, string> = {
  closed: CLOSED_TEXT,
  closed_see: `${CLOSED_TEXT} Antes de descartar, veja a loja encerrada.`,
  not_started:
    "Não foi possível enviar agora. Recarregue a página e tente novamente.",
  other_store: "Daqui não dá para enviar o que é desta loja.",
  plan: `${PLAN_TEXT} Escreva para o suporte: ${SUPPORT_EMAIL}.`,
  plan_manager: `${PLAN_TEXT} Se você acabou de assinar, recarregue a página.`,
};

/** Where the row itself leads, for the reasons that sending again does not solve. */
function rowLink({ organizationId, unsent }: BlockedWorkspace) {
  if (unsent === "closed_see") {
    return {
      href: closedStorePath({ storeId: organizationId }),
      text: DEVICE_CLOSED_LINK,
    };
  }
  return unsent === "plan_manager"
    ? { href: SUBSCRIPTION_HREF, text: "Ver Assinatura" }
    : null;
}

function BlockedRow({ item }: { item: BlockedWorkspace }) {
  const link = rowLink(item);
  return (
    <li className="[overflow-wrap:anywhere]">
      <strong className="font-semibold">{item.label}</strong>:{" "}
      {countText(item.total, "alteração", "alterações")}.{" "}
      {item.unsent ? UNSENT_TEXT[item.unsent] : REASON_TEXT[item.reason]}
      {link ? (
        <TextLink className="block w-fit" href={link.href}>
          {link.text}
        </TextLink>
      ) : null}
    </li>
  );
}

function sentText(sending: number, total: number): string {
  if (sending < total) {
    return pluralWord(
      sending,
      "1 delas já foi enviada e pode ter chegado ao Polaris: confira antes se ela apareceu lá.",
      `${sending} delas já foram enviadas e podem ter chegado ao Polaris: confira antes se elas apareceram lá.`
    );
  }
  return pluralWord(
    total,
    "Ela já foi enviada e pode ter chegado ao Polaris: confira antes se apareceu lá.",
    "Elas já foram enviadas e podem ter chegado ao Polaris: confira antes se apareceram lá."
  );
}

function discardText(sending: number, total: number): string {
  const apaga = `Isto apaga ${countText(total, "alteração", "alterações")} deste aparelho`;
  const encerra = "e depois encerra a sessão.";
  if (sending === 0) {
    return `${apaga}, sem ${pluralWord(total, "enviá-la", "enviá-las")} ao Polaris, ${encerra}`;
  }
  return `${apaga} ${encerra} ${sentText(sending, total)}`;
}

function LeavingPanel({
  children,
  description,
  title,
}: {
  children: ReactNode;
  description: ReactNode;
  title: string;
}) {
  const descriptionId = useId();
  return (
    <Block
      aria-describedby={descriptionId}
      className="font-sans"
      role="alertdialog"
      title={title}
      variant="plain"
    >
      <p className="text-muted-foreground" id={descriptionId}>
        {description}
      </p>
      {children}
    </Block>
  );
}

export function LogoutDialog({
  blocked,
  busy = false,
  errorMessage = null,
  onCancel,
  onDiscard,
  onRetry,
  onShowAttention,
}: LogoutDialogProps) {
  const [confirming, setConfirming] = useState(false);
  const { changingStep, onPurpose } = useStepClicks();
  const phraseId = useId();
  const confirmRef = useRef<HTMLDivElement>(null);
  const askRef = useRef<HTMLButtonElement>(null);
  const backToAsk = useRef<boolean>(false);
  // the focus goes to the box, never to the destructive button: a repeated Enter must not discard
  useEffect(() => {
    if (confirming) {
      confirmRef.current?.focus();
    } else if (backToAsk.current) {
      backToAsk.current = false;
      askRef.current?.focus();
    }
  }, [confirming]);
  const askDiscard = useCallback(() => setConfirming(true), []);
  const keep = useCallback(() => {
    backToAsk.current = true;
    setConfirming(false);
  }, []);
  const keepUnlessBusy = useCallback(() => {
    if (!busy) {
      keep();
    }
  }, [busy, keep]);
  const confirmDiscard = useCallback(() => {
    setConfirming(false);
    onDiscard();
  }, [onDiscard]);

  const total = blocked.reduce((sum, item) => sum + item.total, 0);
  const sending = blocked.reduce((sum, item) => sum + item.sending, 0);
  const sendable = blocked.filter(
    (item) => item.unsent === undefined || item.unsent === "not_started"
  );
  const canSend = sendable.length > 0;
  // Pendências lists the store on screen only
  const needsAttention = sendable.some(
    (item) => item.attention.items.length > 0
  );

  return (
    <LeavingPanel
      description={
        <>
          Este aparelho guarda {countText(total, "alteração", "alterações")} que
          o Polaris ainda não recebeu. Se você sair agora
          {canSend ? " sem enviar" : ""},{" "}
          {pluralWord(total, "ela se perde", "elas se perdem")}.
        </>
      }
      title="Trabalho não enviado"
    >
      <ul className="m-0 grid list-none gap-1.5 p-0 text-support">
        {blocked.map((item) => (
          <BlockedRow item={item} key={item.organizationId ?? item.label} />
        ))}
      </ul>
      {errorMessage ? (
        <ResultAlert tone="error">{errorMessage}</ResultAlert>
      ) : null}
      {confirming ? (
        // A named block for the focus to land on, not a form section: no fieldset (it would also switch its buttons off).
        // biome-ignore lint/a11y/useSemanticElements: see above
        // biome-ignore lint/a11y/noNoninteractiveElementInteractions: Esc is caught where the focus is, like InlineConfirm; the box is focusable (tabIndex -1)
        <div
          aria-labelledby={phraseId}
          className="focus-ring grid gap-3"
          onKeyDown={escapeKeeps(true, keepUnlessBusy)}
          ref={confirmRef}
          role="group"
          tabIndex={-1}
        >
          <ResultAlert sentenceId={phraseId} tone="error">
            {discardText(sending, total)}
          </ResultAlert>
          <Button {...changingStep(keep)} type="button" variant="outline">
            Voltar
          </Button>
          <Button
            disabled={busy}
            {...onPurpose(confirmDiscard)}
            type="button"
            variant="destructive"
          >
            Descartar e sair
          </Button>
        </div>
      ) : (
        <div className="grid gap-3">
          {canSend ? (
            <Button disabled={busy} onClick={onRetry} type="button">
              Tentar enviar novamente
            </Button>
          ) : null}
          {needsAttention && onShowAttention ? (
            <Button
              disabled={busy}
              onClick={onShowAttention}
              type="button"
              variant="outline"
            >
              Ver Pendências
            </Button>
          ) : null}
          <Button
            disabled={busy}
            {...onPurpose(onCancel)}
            type="button"
            variant={canSend ? "outline" : "default"}
          >
            Ficar conectado
          </Button>
          <Button
            disabled={busy}
            {...changingStep(askDiscard)}
            ref={askRef}
            type="button"
            variant="destructive"
          >
            Descartar e sair…
          </Button>
        </div>
      )}
    </LeavingPanel>
  );
}

/**
 * Asked before "Sair" drops the mark of a sale sent with no answer, which is what keeps the same cart typed again
 * from being recorded twice.
 */
export function UnansweredSaleDialog({
  busy = false,
  onCancel,
  onLeave,
}: {
  busy?: boolean;
  onCancel: () => void;
  onLeave: () => void;
}) {
  return (
    <LeavingPanel
      description="A última venda não teve resposta e pode já ter sido registrada. Se sair, confira o Histórico antes de registrar de novo."
      title="Sair com uma venda sem confirmação?"
    >
      <div className="grid gap-3">
        <Button
          disabled={busy}
          onClick={onCancel}
          type="button"
          variant="outline"
        >
          Ficar conectado
        </Button>
        <Button
          disabled={busy}
          onClick={onLeave}
          type="button"
          variant="destructive"
        >
          Sair mesmo assim
        </Button>
      </div>
    </LeavingPanel>
  );
}

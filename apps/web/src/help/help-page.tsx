import { LEGAL_PATHS } from "@polaris/domain/legal/legal-documents";
import CheckIcon from "lucide-react/dist/esm/icons/check";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { Block, BlockHeader, BlockPanel } from "@/ui/block";
import { Button } from "@/ui/button";
import { NewTabHint } from "@/ui/new-tab-hint";
import { TextLink } from "@/ui/text-link";
import { SUPPORT_CLASS } from "@/ui/title-class";
import { HELP_LABEL } from "../app-shell/navigation-model";
import { ScreenTitle, TitleLine } from "../app-shell/screen-title";
import { DPO_EMAIL, mailtoHref, SUPPORT_EMAIL } from "../lib/support-contact";

export const HELP_INTRO =
  "O Polaris não tem chat nem telefone. Escreva um e-mail e diga o nome da loja e o que aconteceu.";
export const SUPPORT_LINE = "Dúvidas sobre o app, a assinatura ou um erro.";
export const DPO_LINE =
  "Pedidos e dúvidas sobre os seus dados pessoais ou sobre a Política de Privacidade vão ao encarregado (DPO).";
export const BEFORE_WRITING = [
  "Se o app não abre ou mostra erro, recarregue a página e tente novamente.",
  "Anote a versão do app: ela fica no fim de Configurações.",
] as const;

const COPIED_LABEL_MS = 2000;

/** A phone with no mail app does nothing on a `mailto:`: the address can be copied beside it. */
function CopyAddress({ address }: { address: string }) {
  const [state, setState] = useState<"copied" | "failed" | null>(null);
  const [copies, setCopies] = useState(0);
  useEffect(() => {
    if (copies === 0) {
      return;
    }
    const timer = setTimeout(() => setState(null), COPIED_LABEL_MS);
    return () => clearTimeout(timer);
  }, [copies]);
  const copy = useCallback(() => {
    if (navigator.clipboard === undefined) {
      setState("failed");
      return;
    }
    navigator.clipboard
      .writeText(address)
      .then(() => {
        setState("copied");
        setCopies((count) => count + 1);
      })
      .catch(() => setState("failed"));
  }, [address]);
  return (
    <>
      <Button
        aria-label={state === "copied" ? "Copiado" : `Copiar ${address}`}
        onClick={copy}
        size="sm"
        type="button"
        variant="outline"
      >
        {state === "copied" ? (
          <>
            <CheckIcon aria-hidden="true" data-icon="inline-start" />
            Copiado
          </>
        ) : (
          "Copiar"
        )}
      </Button>
      <p className="sr-only" role="status">
        {state === "copied" ? "E-mail copiado." : null}
      </p>
      {state === "failed" ? (
        <p className={cn(SUPPORT_CLASS, "m-0 basis-full")} role="status">
          Não foi possível copiar. Selecione o e-mail e copie.
        </p>
      ) : null}
    </>
  );
}

function AddressLink({ address, label }: { address: string; label: string }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-5">
      <TextLink
        aria-label={`${label}: ${address}`}
        className="w-fit max-w-full select-text text-section [overflow-wrap:anywhere]"
        href={mailtoHref(address)}
      >
        {address}
      </TextLink>
      <CopyAddress address={address} />
    </div>
  );
}

function ContactCard({
  address,
  children,
  id,
  label,
  title,
}: {
  address: string;
  children: ReactNode;
  id: string;
  label: string;
  title: string;
}) {
  return (
    <Block aria-labelledby={id}>
      <BlockHeader id={id} title={title} />
      <BlockPanel className="gap-2">
        <p className="m-0 text-muted-foreground text-sm">{children}</p>
        <AddressLink address={address} label={label} />
      </BlockPanel>
    </Block>
  );
}

/**
 * Ajuda e contato: static text and two `mailto:` links, no request of its own, so the page opens offline from the copy of
 * the shell. The addresses are the ones of the legal texts (`lib/support-contact`).
 */
export function HelpPage() {
  return (
    <div className="grid max-w-read gap-6">
      <div className="grid gap-4">
        <header className="grid gap-1">
          <TitleLine>
            <ScreenTitle>{HELP_LABEL}</ScreenTitle>
          </TitleLine>
          <p className="m-0 text-muted-foreground">{HELP_INTRO}</p>
        </header>
        <ContactCard
          address={SUPPORT_EMAIL}
          id="ajuda-suporte"
          label="Escrever para o suporte"
          title="Suporte"
        >
          {SUPPORT_LINE}
        </ContactCard>
        <ContactCard
          address={DPO_EMAIL}
          id="ajuda-dados-pessoais"
          label="Escrever ao encarregado de dados"
          title="Dados pessoais"
        >
          {DPO_LINE}
        </ContactCard>
      </div>
      <section aria-labelledby="ajuda-antes" className="grid gap-2">
        <h2 className="text-section" id="ajuda-antes">
          Antes de escrever
        </h2>
        <ul className="m-0 grid list-disc gap-1 pl-5 text-muted-foreground">
          <li>{BEFORE_WRITING[0]}</li>
          <li>
            {BEFORE_WRITING[1]}{" "}
            <TextLink href="/configuracoes#versao-do-app">
              Ver a versão
            </TextLink>
          </li>
        </ul>
      </section>
      <p className="m-0 flex flex-wrap gap-3 text-muted-foreground text-sm">
        <TextLink
          href={LEGAL_PATHS.terms}
          rel="noopener noreferrer"
          target="_blank"
        >
          Termos de Uso
          <NewTabHint />
        </TextLink>
        <TextLink
          href={LEGAL_PATHS.privacy}
          rel="noopener noreferrer"
          target="_blank"
        >
          Política de Privacidade
          <NewTabHint />
        </TextLink>
      </p>
    </div>
  );
}

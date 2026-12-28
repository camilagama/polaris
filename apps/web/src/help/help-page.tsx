import {
  type ReactNode,
  useCallback,
  useState,
  useSyncExternalStore,
} from "react";
import { cn } from "@/lib/utils";
import { Block, BlockHeader, BlockPanel } from "@/ui/block";
import { CopyButton, type CopyResult } from "@/ui/copy-button";
import { TextLink } from "@/ui/text-link";
import { SUPPORT_CLASS } from "@/ui/title-class";
import { PrivacyLink, TermsLink } from "../app-shell/legal-links";
import { HELP_LABEL } from "../app-shell/navigation-model";
import { ScreenTitle, TitleLine } from "../app-shell/screen-title";
import {
  DPO_EMAIL,
  mailtoHref,
  SUPPORT_EMAIL,
  supportMailtoHref,
} from "../lib/support-contact";
import { readPageBuild } from "../pwa/page-build";
import { getUpdateStore } from "../pwa/runtime";
import { versionText } from "../settings/app-version-line";

export const HELP_INTRO =
  "O Polaris não tem chat nem telefone. Escreva um e-mail e diga o nome da loja e o que aconteceu.";
export const SUPPORT_LINE = "Dúvidas sobre o app, a assinatura ou um erro.";
export const DPO_LINE =
  "Pedidos e dúvidas sobre os seus dados pessoais ou sobre a Política de Privacidade vão ao encarregado (DPO).";
export const BEFORE_WRITING = [
  "Se o app não abre ou mostra erro, recarregue a página e tente novamente.",
  "Anote a versão do app: ela fica no fim de Configurações.",
] as const;

const COPY_SENTENCE: Record<CopyResult, string> = {
  copied: "E-mail copiado.",
  failed: "Não foi possível copiar. Selecione o e-mail e copie.",
};

/** A phone with no mail app does nothing on a `mailto:`: the address can be copied beside it. */
function CopyAddress({ address }: { address: string }) {
  const [state, setState] = useState<CopyResult | null>(null);
  const rest = useCallback(() => setState(null), []);
  return (
    <>
      <CopyButton
        name={`Copiar ${address}`}
        onRest={rest}
        onResult={setState}
        text={address}
      />
      {/* a screen reader may skip a region that enters with its text: this one is always on the page */}
      <p className="sr-only" role="status">
        {state ? COPY_SENTENCE[state] : null}
      </p>
      {state === "failed" ? (
        <p aria-hidden="true" className={cn(SUPPORT_CLASS, "m-0 basis-full")}>
          {COPY_SENTENCE.failed}
        </p>
      ) : null}
    </>
  );
}

const subscribeToNothing = () => () => undefined;

/**
 * The version line of Configurações, from the same build. A page under a service worker learns it after the first
 * paint, so the line is followed; it is null until then.
 */
function useVersionLine(): string | null {
  const store = getUpdateStore();
  const read = () =>
    versionText(store ? store.getSnapshot().current : readPageBuild());
  return useSyncExternalStore(
    store?.subscribe ?? subscribeToNothing,
    read,
    read
  );
}

function AddressLink({
  address,
  href,
  label,
}: {
  address: string;
  href: string;
  label: string;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-5">
      <TextLink
        aria-label={`${label}: ${address}`}
        className="w-fit max-w-full select-text text-section [overflow-wrap:anywhere]"
        href={href}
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
  href,
  id,
  label,
  title,
}: {
  address: string;
  children: ReactNode;
  href: string;
  id: string;
  label: string;
  title: string;
}) {
  return (
    <Block aria-labelledby={id}>
      <BlockHeader id={id} title={title} />
      <BlockPanel className="gap-2">
        <p className="m-0 text-pretty text-muted-foreground text-sm">
          {children}
        </p>
        <AddressLink address={address} href={href} label={label} />
      </BlockPanel>
    </Block>
  );
}

/**
 * Ajuda e contato: static text and two `mailto:` links, no request of its own, so the page opens offline from the copy of
 * the shell. The addresses are the ones of the legal texts (`lib/support-contact`).
 */
export function HelpPage() {
  const version = useVersionLine();
  return (
    <div className="grid max-w-read gap-6">
      <div className="grid gap-4">
        <header className="grid gap-1">
          <TitleLine>
            <ScreenTitle>{HELP_LABEL}</ScreenTitle>
          </TitleLine>
          <p className="m-0 text-pretty text-muted-foreground">{HELP_INTRO}</p>
        </header>
        <ContactCard
          address={SUPPORT_EMAIL}
          href={supportMailtoHref(SUPPORT_EMAIL, version)}
          id="ajuda-suporte"
          label="Escrever para o suporte"
          title="Suporte"
        >
          {SUPPORT_LINE}
        </ContactCard>
        <ContactCard
          address={DPO_EMAIL}
          href={mailtoHref(DPO_EMAIL)}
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
        <ul className="m-0 grid list-disc gap-1 text-pretty pl-5 text-muted-foreground">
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
        <TermsLink />
        <PrivacyLink />
      </p>
    </div>
  );
}

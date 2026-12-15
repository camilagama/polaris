import { cn } from "@/lib/utils";
import { LinkButton } from "@/ui/link-button";
import { SUPPORT_CLASS } from "@/ui/title-class";
import { StatePanel } from "./state-panel";

interface NotFoundPageProps {
  pathname: string;
}

/** Unknown addresses end here instead of silently opening another screen. */
export function NotFoundPage({ pathname }: NotFoundPageProps) {
  return (
    <StatePanel
      actions={
        <>
          <LinkButton className="max-md:w-full" href="/" size="xl">
            Ir para o Início
          </LinkButton>
          <LinkButton href="/sales/history" size="xl" variant="outline">
            Ver o histórico
          </LinkButton>
        </>
      }
      eyebrow="Erro 404"
      title="Página não encontrada"
      titleId="app-not-found-title"
    >
      <div className="grid gap-1">
        <p className="text-muted-foreground">Esta página não existe.</p>
        {/* one line of its own: a long address ends in an ellipsis instead of breaking inside a word and splitting the fill */}
        <p className={cn("truncate", SUPPORT_CLASS)}>
          <code className="rounded-sm bg-muted px-1 font-mono text-foreground">
            {pathname}
          </code>
        </p>
      </div>
    </StatePanel>
  );
}

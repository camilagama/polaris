import { buttonVariants } from "@/ui/button";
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
          <a
            className={buttonVariants({
              className: "max-md:w-full",
              size: "xl",
            })}
            data-slot="button"
            href="/"
          >
            Ir para o Início
          </a>
          <a
            className={buttonVariants({ variant: "outline" })}
            data-slot="button"
            href="/sales/history"
          >
            Ver o histórico
          </a>
        </>
      }
      eyebrow="Erro 404"
      title="Página não encontrada"
      titleId="app-not-found-title"
    >
      <div className="grid gap-1">
        <p className="text-muted-foreground">Esta página não existe.</p>
        {/* one line of its own: a long address ends in an ellipsis instead of breaking inside a word and splitting the fill */}
        <p
          className="truncate text-muted-foreground text-support"
          title={pathname}
        >
          <code className="rounded-sm bg-muted px-1 font-mono text-foreground">
            {pathname}
          </code>
        </p>
      </div>
    </StatePanel>
  );
}

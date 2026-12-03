import TriangleAlertIcon from "lucide-react/dist/esm/icons/triangle-alert";
import { Component, type ErrorInfo, type ReactNode } from "react";
import { Button, buttonVariants } from "@/ui/button";
import { ResultAlert } from "@/ui/result-notice";
import { reportClientError } from "../lib/client-errors";
import { isChunkLoadError, reloadOnceForChunkError } from "./chunk-load-error";
import { StatePanel } from "./state-panel";

interface ErrorBoundaryProps {
  children: ReactNode;
  /** The failure of the whole app, outside the shell: the panel stands alone on the page. */
  fullPage?: boolean;
  /** Shown above the actions; the technical error is never displayed. */
  message?: string;
  /** Called on "Tentar novamente" (but a chunk that did not download reloads the page): resets the lazy screen it shows. */
  onRetry?: () => void;
}

interface ErrorBoundaryState {
  /** The screen failed to download (its `import()`), not to render. */
  chunkFailed: boolean;
  failed: boolean;
}

function browserStorage(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/**
 * Keeps a failing screen from blanking the whole app. It explains the failure
 * in plain language and offers a retry; it never shows stack traces.
 */
export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  override state: ErrorBoundaryState = { chunkFailed: false, failed: false };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return { chunkFailed: isChunkLoadError(error), failed: true };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    // One report, to Sentry when the build has its DSN or else to the route of the Worker when the build has it on
    // (ADR 0098, amended); the fallback below is the contract either way.
    reportClientError(error, {
      boundary: this.props.fullPage ? "app" : "screen",
      kind: isChunkLoadError(error) ? "chunk" : "boundary",
      renderInfo: info,
    });
  }

  readonly handleRetry = () => {
    // `React.lazy` keeps the rejected promise of the import, so rendering again cannot recover a chunk that did not
    // download: reload the page (once; a second failure in a row only asks the import again, below).
    if (
      this.state.chunkFailed &&
      reloadOnceForChunkError(browserStorage(), Date.now(), () =>
        window.location.reload()
      )
    ) {
      return;
    }
    this.props.onRetry?.();
    this.setState({ chunkFailed: false, failed: false });
  };

  override render(): ReactNode {
    if (!this.state.failed) {
      return this.props.children;
    }
    return (
      <StatePanel
        actions={
          <>
            <Button
              className="max-md:w-full"
              onClick={this.handleRetry}
              size="xl"
              type="button"
            >
              Tentar novamente
            </Button>
            <a
              className={buttonVariants({ variant: "outline" })}
              data-slot="button"
              href="/"
            >
              Ir para o Início
            </a>
          </>
        }
        fullPage={this.props.fullPage ?? false}
        icon={
          <TriangleAlertIcon aria-hidden="true" className="text-destructive" />
        }
        role="alert"
        title="Esta tela não abriu"
        titleId="app-error-title"
      >
        <ResultAlert announce={false} tone="error">
          {this.props.message ?? "Se continuar, recarregue a página."}
        </ResultAlert>
      </StatePanel>
    );
  }
}

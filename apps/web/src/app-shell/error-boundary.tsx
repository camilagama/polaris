import TriangleAlertIcon from "lucide-react/dist/esm/icons/triangle-alert";
import { Component, type ErrorInfo, type ReactNode } from "react";
import { Button } from "@/ui/button";
import { LinkButton } from "@/ui/link-button";
import { ResultAlert } from "@/ui/result-notice";
import { reportClientError } from "../lib/client-errors";
import { RETRY_TEXT } from "../lib/retry-text";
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
  /**
   * For a boundary around a page that has not mounted anything yet: a failed download of that page reloads it once
   * by itself (the deploy swapped the file; the person did nothing wrong) instead of showing the panel. Leave it off
   * wherever another mounted screen could hold work not yet sent, which a reload would erase.
   */
  reloadOnChunkError?: boolean;
}

interface ErrorBoundaryState {
  /** The screen failed to download (its `import()`), not to render. */
  chunkFailed: boolean;
  failed: boolean;
  /** The page is being reloaded for a failed chunk: nothing is drawn, so the panel never shows over it. */
  reloading?: boolean;
}

function browserStorage(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

const AUTO_RELOAD_MARK = "polaris:page-auto-reload";

/**
 * The automatic reload has its own brake, apart from the 10 s window of the button: the window was made for a reload
 * the person asks for, and a download that fails only after more than 10 s would otherwise reload the page forever.
 * The mark is written first, before the window of the button is spent, so a storage that refuses it leaves the first
 * click of the button its reload. It is never cleared, so a tab reloads by itself at most once; without usable storage it
 * does not reload at all.
 */
function reloadByItself(): boolean {
  const storage = browserStorage();
  if (!storage) {
    return false;
  }
  try {
    if (storage.getItem(AUTO_RELOAD_MARK)) {
      return false;
    }
  } catch {
    return false;
  }
  try {
    storage.setItem(AUTO_RELOAD_MARK, "1");
  } catch {
    return false;
  }
  return reloadOnceForChunkError(storage, Date.now(), () =>
    window.location.reload()
  );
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
    // Offline a reload would land on the browser's error page instead of this panel.
    // setState in this phase is rendered before the browser paints, so the panel of the first render is never seen
    if (
      this.props.reloadOnChunkError &&
      isChunkLoadError(error) &&
      navigator.onLine !== false &&
      reloadByItself()
    ) {
      this.setState({ reloading: true });
    }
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
    if (this.state.reloading) {
      return null;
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
              {RETRY_TEXT}
            </Button>
            <LinkButton href="/" size="xl" variant="outline">
              Ir para o Início
            </LinkButton>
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
          {this.props.message ?? "Se não abrir de novo, recarregue a página."}
        </ResultAlert>
      </StatePanel>
    );
  }
}

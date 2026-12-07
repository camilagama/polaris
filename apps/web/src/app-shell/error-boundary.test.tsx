import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { reportClientError } from "../lib/client-errors";
import { reportRenderError } from "../observability/sentry";
import { ErrorBoundary } from "./error-boundary";

vi.mock("../lib/client-errors", () => ({ reportClientError: vi.fn() }));
vi.mock("../observability/sentry", () => ({
  reportRenderError: vi.fn(),
  sentryActive: vi.fn(() => false),
}));

const ALERT_SECTION = /<section[^>]*role="alert"[^>]*>(.*)<\/section>/s;

const CHUNK_ERROR = new TypeError(
  "Failed to fetch dynamically imported module: https://app.example/assets/expenses-page-DzKt9t-U.js"
);

function memoryStorage() {
  const values: Record<string, string> = {};
  return {
    getItem: (key: string) => values[key] ?? null,
    setItem: (key: string, value: string) => {
      values[key] = value;
    },
  };
}

function boundaryFailedWith(error: unknown, onRetry?: () => void) {
  const boundary = new ErrorBoundary(
    onRetry ? { children: null, onRetry } : { children: null }
  );
  boundary.state = ErrorBoundary.getDerivedStateFromError(error);
  const setState = vi.fn();
  boundary.setState = setState;
  return { boundary, setState };
}

function stubBrowser() {
  const reload = vi.fn();
  vi.stubGlobal("window", {
    location: { reload },
    sessionStorage: memoryStorage(),
  });
  return reload;
}

describe("Tentar novamente", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("reloads the page when the screen's chunk did not download, because React.lazy keeps the failed import", () => {
    const reload = stubBrowser();
    const onRetry = vi.fn();
    const { boundary, setState } = boundaryFailedWith(CHUNK_ERROR, onRetry);
    boundary.handleRetry();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(setState).not.toHaveBeenCalled();
    expect(onRetry).not.toHaveBeenCalled();
  });

  it("does not reload twice in a row: the second try resets the lazy screen and renders again", () => {
    const reload = stubBrowser();
    const onRetry = vi.fn();
    const { boundary, setState } = boundaryFailedWith(CHUNK_ERROR, onRetry);
    boundary.handleRetry();
    boundary.handleRetry();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(setState).toHaveBeenCalledWith({
      chunkFailed: false,
      failed: false,
    });
  });

  it("resets the lazy screen and renders again, with no reload, for any other error", () => {
    const reload = stubBrowser();
    const onRetry = vi.fn();
    const { boundary, setState } = boundaryFailedWith(
      new TypeError("x is not a function"),
      onRetry
    );
    boundary.handleRetry();
    expect(reload).not.toHaveBeenCalled();
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(setState).toHaveBeenCalledWith({
      chunkFailed: false,
      failed: false,
    });
  });
});

describe("the report of a caught error", () => {
  const info = { componentStack: "\n    at Screen" };

  afterEach(() => {
    vi.clearAllMocks();
  });

  it.each([
    ["the whole page", { fullPage: true }, "app"],
    ["a screen", {}, "screen"],
  ] as const)(
    "reports once, as a boundary of %s, with React's info for Sentry",
    (_label, props, boundary) => {
      const error = new TypeError("x is not a function");
      const instance = new ErrorBoundary({ children: null, ...props });
      instance.componentDidCatch(error, info);
      expect(reportClientError).toHaveBeenCalledTimes(1);
      expect(reportClientError).toHaveBeenCalledWith(error, {
        boundary,
        kind: "boundary",
        renderInfo: info,
      });
    }
  );

  it("reports a screen that did not download as kind chunk", () => {
    const instance = new ErrorBoundary({ children: null, fullPage: true });
    instance.componentDidCatch(CHUNK_ERROR, info);
    expect(reportClientError).toHaveBeenCalledTimes(1);
    expect(reportClientError).toHaveBeenCalledWith(CHUNK_ERROR, {
      boundary: "app",
      kind: "chunk",
      renderInfo: info,
    });
  });

  it("leaves Sentry to the one report entry: it never calls reportRenderError itself", () => {
    const instance = new ErrorBoundary({ children: null });
    instance.componentDidCatch(new Error("x"), info);
    expect(reportRenderError).not.toHaveBeenCalled();
  });
});

describe("the failure of a screen, said to the screen reader", () => {
  const failedMarkup = () => {
    const boundary = new ErrorBoundary({ children: null });
    boundary.state = ErrorBoundary.getDerivedStateFromError(
      new TypeError("x is not a function")
    );
    return renderToStaticMarkup(boundary.render());
  };

  it("the alert holds the title, so the sentence that says what happened is heard with the one that says what to do", () => {
    const markup = failedMarkup();
    const alert = ALERT_SECTION.exec(markup);
    expect(alert?.[1]).toContain("Esta tela não abriu");
    expect(alert?.[1]).toContain("Se não abrir de novo, recarregue a página.");
  });

  it("the paragraph is not a second alert", () => {
    expect(failedMarkup().match(/role="alert"/g)).toHaveLength(1);
  });
});

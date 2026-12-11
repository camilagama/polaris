import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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

describe("a page that did not download, in a boundary that reloads by itself", () => {
  const info = { componentStack: "\n    at Page" };
  const PANEL_TITLE = "Esta tela não abriu";
  const NOW = Date.UTC(2026, 11, 10, 12, 0, 0);

  beforeEach(() => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  function caughtBy(
    error: unknown,
    props: { reloadOnChunkError?: boolean } = { reloadOnChunkError: true }
  ) {
    const boundary = new ErrorBoundary({ children: null, ...props });
    boundary.state = ErrorBoundary.getDerivedStateFromError(error);
    boundary.setState = vi.fn((update) => {
      boundary.state = { ...boundary.state, ...(update as object) };
    });
    boundary.componentDidCatch(error as Error, info);
    return boundary;
  }

  function panelOf(boundary: ErrorBoundary) {
    const rendered = boundary.render();
    return rendered === null ? null : renderToStaticMarkup(rendered);
  }

  it("reloads once and draws no panel on the first failure", () => {
    const reload = stubBrowser();
    const boundary = caughtBy(CHUNK_ERROR);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(panelOf(boundary)).toBeNull();
  });

  it("shows the panel with both actions when it reloaded a moment ago, and does not reload again", () => {
    const reload = stubBrowser();
    window.sessionStorage.setItem("polaris:chunk-reload-at", String(NOW));
    const markup = panelOf(caughtBy(CHUNK_ERROR));
    expect(reload).not.toHaveBeenCalled();
    expect(markup).toContain(PANEL_TITLE);
    expect(markup).toContain("Tentar novamente");
    expect(markup).toContain("Ir para o Início");
  });

  it("writes the mark of its own before it reloads by itself", () => {
    const markWhenReloading: (string | null)[] = [];
    vi.stubGlobal("window", {
      location: {
        reload: () =>
          markWhenReloading.push(
            window.sessionStorage.getItem("polaris:page-auto-reload")
          ),
      },
      sessionStorage: memoryStorage(),
    });
    caughtBy(CHUNK_ERROR);
    expect(markWhenReloading).toHaveLength(1);
    expect(markWhenReloading[0]).not.toBeNull();
  });

  it("shows the panel, with no reload, when the mark of its own cannot be written", () => {
    const reload = vi.fn();
    const storage = memoryStorage();
    vi.stubGlobal("window", {
      location: { reload },
      sessionStorage: {
        getItem: storage.getItem,
        setItem: (key: string, value: string) => {
          if (key === "polaris:page-auto-reload") {
            throw new Error("quota");
          }
          storage.setItem(key, value);
        },
      },
    });
    expect(panelOf(caughtBy(CHUNK_ERROR))).toContain(PANEL_TITLE);
    expect(reload).not.toHaveBeenCalled();
  });

  it("leaves the window of the button intact when the mark of its own cannot be written: the first click reloads", () => {
    const reload = vi.fn();
    const storage = memoryStorage();
    vi.stubGlobal("window", {
      location: { reload },
      sessionStorage: {
        getItem: storage.getItem,
        setItem: (key: string, value: string) => {
          if (key === "polaris:page-auto-reload") {
            throw new Error("quota");
          }
          storage.setItem(key, value);
        },
      },
    });
    const boundary = caughtBy(CHUNK_ERROR);
    expect(panelOf(boundary)).toContain(PANEL_TITLE);
    expect(reload).not.toHaveBeenCalled();
    boundary.handleRetry();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("shows the panel, with no reload, when the tab already reloaded by itself, even if the window of the button is long past", () => {
    const reload = stubBrowser();
    window.sessionStorage.setItem("polaris:page-auto-reload", "1");
    window.sessionStorage.setItem(
      "polaris:chunk-reload-at",
      String(NOW - 60_000)
    );
    const markup = panelOf(caughtBy(CHUNK_ERROR));
    expect(reload).not.toHaveBeenCalled();
    expect(markup).toContain(PANEL_TITLE);
    expect(markup).toContain("Tentar novamente");
  });

  it("shows the panel, with no loop, when the tab cannot remember it reloaded", () => {
    const reload = vi.fn();
    vi.stubGlobal("window", {
      location: { reload },
      get sessionStorage(): Storage {
        throw new Error("storage is blocked");
      },
    });
    expect(panelOf(caughtBy(CHUNK_ERROR))).toContain(PANEL_TITLE);
    expect(reload).not.toHaveBeenCalled();
  });

  it("shows the panel, with no reload, while the device is offline", () => {
    const reload = stubBrowser();
    vi.stubGlobal("navigator", { onLine: false });
    expect(panelOf(caughtBy(CHUNK_ERROR))).toContain(PANEL_TITLE);
    expect(reload).not.toHaveBeenCalled();
  });

  it("shows the panel, with no reload, for an error that is not a failed download", () => {
    const reload = stubBrowser();
    expect(panelOf(caughtBy(new Error("boom")))).toContain(PANEL_TITLE);
    expect(reload).not.toHaveBeenCalled();
  });

  it("shows the panel, with no reload, for a failed download in a boundary without the property", () => {
    const reload = stubBrowser();
    expect(panelOf(caughtBy(CHUNK_ERROR, {}))).toContain(PANEL_TITLE);
    expect(reload).not.toHaveBeenCalled();
  });

  it("still reloads once on the button of a boundary without the property", () => {
    const reload = stubBrowser();
    const boundary = caughtBy(CHUNK_ERROR, {});
    boundary.handleRetry();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["reloads", true],
    ["shows the panel", false],
  ] as const)("reports the failure once when it %s", (_label, firstTime) => {
    stubBrowser();
    if (!firstTime) {
      window.sessionStorage.setItem("polaris:chunk-reload-at", String(NOW));
    }
    caughtBy(CHUNK_ERROR);
    expect(reportClientError).toHaveBeenCalledTimes(1);
    expect(reportClientError).toHaveBeenCalledWith(CHUNK_ERROR, {
      boundary: "screen",
      kind: "chunk",
      renderInfo: info,
    });
  });
});

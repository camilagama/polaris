// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ErrorBoundary } from "./error-boundary";

vi.mock("../lib/client-errors", () => ({ reportClientError: vi.fn() }));

const NOW = Date.UTC(2026, 11, 10, 12, 0, 0);
const reload = vi.fn<() => void>();

function MissingPage(): never {
  throw new TypeError(
    "Failed to fetch dynamically imported module: /assets/x.js"
  );
}

function openMissingPage() {
  return render(
    <ErrorBoundary reloadOnChunkError>
      <MissingPage />
    </ErrorBoundary>
  );
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  reload.mockReset();
  window.sessionStorage.clear();
  vi.spyOn(window.location, "reload").mockImplementation(reload);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("a recarga sozinha da página que não baixou", () => {
  it("mostra o painel, e não uma tela em branco, quando a leitura da marca falha", () => {
    vi.stubGlobal("sessionStorage", {
      getItem: () => {
        throw new Error("storage is blocked");
      },
      setItem: () => undefined,
    });
    openMissingPage();

    expect(screen.getByRole("alert").textContent).toContain(
      "Esta tela não abriu"
    );
    expect(reload).not.toHaveBeenCalled();
  });

  it("acontece também quando a recarga pedida no botão já é antiga", () => {
    window.sessionStorage.setItem(
      "polaris:chunk-reload-at",
      String(NOW - 60_000)
    );
    openMissingPage();

    expect(reload).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

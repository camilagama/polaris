// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/browser-connection")>()),
  useConnectionOnline: () => true,
}));

const { ChartFailedNote } = await import("./chart-failed");

let root: Root | null = null;
let host: HTMLElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  vi.restoreAllMocks();
});

describe("o Tentar novamente do gráfico que não abriu", () => {
  it("carrega a mesma página outra vez, só quando a pessoa toca", () => {
    const reload = vi
      .spyOn(window.location, "reload")
      .mockImplementation(() => undefined);
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    act(() => {
      root?.render(
        <ChartFailedNote failedText="Falhou" offlineText="Sem conexão" />
      );
    });
    expect(reload).not.toHaveBeenCalled();

    const retry = [...host.querySelectorAll("button")].find(
      (button) => button.textContent === "Tentar novamente"
    );
    if (!retry) {
      throw new Error("o botão Tentar novamente não apareceu");
    }
    act(() => retry.click());

    expect(reload).toHaveBeenCalledTimes(1);
  });
});

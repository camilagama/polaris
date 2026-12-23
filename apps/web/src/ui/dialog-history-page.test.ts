// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let back: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.resetModules();
  window.history.replaceState(null, "");
  back = vi.spyOn(window.history, "back").mockImplementation(() => undefined);
});

afterEach(() => {
  back.mockRestore();
});

describe("a pilha de diálogos da página", () => {
  it("ouve o popstate do navegador: o que esperava o passo atrás roda", async () => {
    const { dialogEntries } = await import("./dialog-history");
    const entries = dialogEntries();
    entries.remove(entries.push());
    const run = vi.fn();
    entries.afterSteps(run);
    expect(run).not.toHaveBeenCalled();

    // o passo chega: o histórico já está na entrada da tela quando o popstate sai
    window.history.replaceState(null, "");
    window.dispatchEvent(new PopStateEvent("popstate"));

    expect(run).toHaveBeenCalledTimes(1);
  });

  it("ao carregar, pula a entrada que a recarga deixou", async () => {
    window.history.replaceState(
      { polarisDialog: { depth: 1, id: "older-1" } },
      ""
    );
    const { dialogEntries } = await import("./dialog-history");

    dialogEntries();

    expect(back).toHaveBeenCalledTimes(1);
  });
});

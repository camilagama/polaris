// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { helpTipTextProblem } from "@/ui/help-tip-text";
import type { StoredPeriodSummary } from "../lib/period-summary-cache";
import { ResultCards } from "./result-cards";

const MARGIN_HELP =
  "O que sobra das vendas líquidas depois das mercadorias e das taxas, em percentual. As despesas da loja, como aluguel, não entram aqui: só no Resultado estimado.";

/** Sales of 1000, goods of 400 and a rent of 500: a result of 100 and a margin of 60%, which is not 100 over 1000. */
const SUMMARY = {
  cards: {
    items: 10,
    marginPercent: "60.00",
    netSales: "1000.00",
    operatingResult: "100.00",
    salesCount: 10,
    ticket: "100.00",
  },
  chain: {},
  generatedAt: "2026-10-25T15:00:00.000Z",
  period: { from: "2026-10-01", to: "2026-10-31" },
  quality: {
    anticipationFeesUnknown: 0,
    itemLines: 10,
    itemLinesWithUnknownCost: 0,
    level: "complete",
    linkedExpenses: 0,
    missing: [],
    operatingExpenses: 1,
    processingFeesUnknown: 0,
    salesCount: 10,
  },
} as unknown as StoredPeriodSummary;

const mounted: (() => void)[] = [];

afterEach(() => {
  for (const unmount of mounted.splice(0)) {
    unmount();
  }
});

function mount() {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() => {
    root.render(
      <ResultCards
        comparison={null}
        onOpenSales={null}
        salesComparison={null}
        summary={SUMMARY}
        today="2026-10-25"
      />
    );
  });
  mounted.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  return host;
}

describe("a ajuda (i) da Margem do Resultado", () => {
  it("explica o percentual que está na tela: antes das despesas da loja", async () => {
    const host = mount();
    expect(host.textContent).toContain("60,00%");
    const button = host.querySelector<HTMLButtonElement>(
      'button[aria-label="Sobre Margem"]'
    );
    expect(button).not.toBeNull();

    await act(async () => {
      button?.click();
      await Promise.resolve();
    });

    const description = document.body.querySelector(
      '[data-slot="popover-description"]'
    );
    expect(description?.textContent).toBe(MARGIN_HELP);
    expect(helpTipTextProblem(description?.textContent ?? "")).toBeNull();
  });
});

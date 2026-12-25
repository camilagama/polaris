// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StoredPeriodSummary } from "../lib/period-summary-cache";
import { KpiCards, type MonthPart } from "./home-kpi-cards";
import type { HomeFigures } from "./use-home";

const hiddenValues = vi.hoisted(() => ({ hidden: false }));

vi.mock("../lib/hidden-values", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/hidden-values")>()),
  useHiddenValues: () => [hiddenValues.hidden, () => undefined],
}));

// the drawing is a chunk of its own: here each line is a mark that says the color it is drawn with
vi.mock("@/ui/charts/on-demand", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/ui/charts/on-demand")>()),
  OnDemandSparkline: ({ color }: { color: string }) => (
    <span data-line={color} />
  ),
}));

const TODAY = "2026-10-23";
const AMOUNT_WITH_DIGIT = /R\$\s?\d/;

function daily(from: string, to: string, result = "5.00", sold = true) {
  const out: Record<string, string | number>[] = [];
  for (
    let moment = Date.parse(`${from}T00:00:00Z`);
    moment <= Date.parse(`${to}T00:00:00Z`);
    moment += 86_400_000
  ) {
    out.push({
      costs: "5.00",
      date: new Date(moment).toISOString().slice(0, 10),
      netSales: sold ? "20.00" : "0.00",
      operatingExpenses: "0.00",
      operatingResult: result,
      salesCount: sold ? 1 : 0,
    });
  }
  return out;
}

function summary(
  from: string,
  to: string,
  days: Record<string, string | number>[],
  result = "345.00"
): StoredPeriodSummary {
  return {
    cards: {
      marginPercent: "70.00",
      netSales: "460.00",
      operatingResult: result,
      salesCount: 23,
      ticket: "20.00",
    },
    daily: days,
    generatedAt: "2026-10-23T15:00:00.000Z",
    period: { from, to },
    quality: {
      itemLines: 23,
      itemLinesWithUnknownCost: 0,
      level: "complete",
    },
  } as unknown as StoredPeriodSummary;
}

function figures({
  result = "5.00",
  soldToday = true,
}: {
  result?: string;
  soldToday?: boolean;
} = {}): HomeFigures {
  const days = daily("2026-10-01", TODAY, result);
  if (!soldToday) {
    days.splice(-1, 1, ...daily(TODAY, TODAY, "0.00", false));
  }
  return {
    before: summary(
      "2026-09-01",
      "2026-09-30",
      daily("2026-09-01", "2026-09-30")
    ),
    month: summary(
      "2026-10-01",
      "2026-10-31",
      days,
      result.startsWith("-") ? "-115.00" : "345.00"
    ),
    today: TODAY,
  };
}

function periodOf(from: string, to: string): MonthPart {
  return {
    kind: "period",
    source: {
      comparison: null,
      kind: "period",
      salesComparison: null,
      summary: summary(from, to, daily(from, to)),
      today: TODAY,
    },
  };
}

function card(id: string): HTMLElement {
  const found = document.getElementById(id)?.closest<HTMLElement>("[data-kpi]");
  if (!found) {
    throw new Error(`no card ${id}`);
  }
  return found;
}

function slider(id: string): HTMLInputElement {
  const found = card(id).querySelector<HTMLInputElement>('input[type="range"]');
  if (!found) {
    throw new Error(`no day control in ${id}`);
  }
  return found;
}

const titleOf = (id: string) => document.getElementById(id)?.textContent;

const moveTo = (id: string, index: number) =>
  fireEvent.change(slider(id), { target: { value: String(index) } });

function helpOf(about: string): string {
  fireEvent.click(screen.getByRole("button", { name: `Sobre ${about}` }));
  return screen.getByRole("dialog").textContent ?? "";
}

beforeEach(() => {
  hiddenValues.hidden = false;
});

afterEach(cleanup);

describe("o controle de dias de Vendas hoje", () => {
  it("com os valores escondidos, o leitor de tela não ouve o valor", () => {
    hiddenValues.hidden = true;
    render(<KpiCards figures={figures()} />);
    const said = slider("home-today").getAttribute("aria-valuetext") ?? "";
    expect(said).toContain("valor escondido");
    expect(said).not.toMatch(AMOUNT_WITH_DIGIT);
  });

  it("voltar ao dia de hoje pelo controle devolve o nome 'Vendas hoje'", () => {
    render(<KpiCards figures={figures()} />);
    const last = Number(slider("home-today").max);
    moveTo("home-today", last - 1);
    expect(titleOf("home-today")).toBe("Vendas em 22/10");
    moveTo("home-today", last);
    expect(titleOf("home-today")).toBe("Vendas hoje");
  });
});

describe("a ajuda de Vendas hoje", () => {
  it("com venda hoje, explica a linha", () => {
    render(<KpiCards figures={figures()} />);
    expect(card("home-today").querySelector("[data-line]")).not.toBeNull();
    expect(helpOf("Vendas hoje")).toContain("Linha: os últimos 30 dias.");
  });

  it("sem venda hoje não há linha, e a ajuda não fala dela", () => {
    render(<KpiCards figures={figures({ soldToday: false })} />);
    expect(card("home-today").querySelector("[data-line]")).toBeNull();
    const help = helpOf("Vendas hoje");
    expect(help).toContain("Vendas líquidas de hoje.");
    expect(help).not.toContain("Linha:");
  });
});

describe("o dia lido num período escolhido", () => {
  it("o cartão diz até que dia vai o que mostra, o do ponto lido", () => {
    render(
      <KpiCards
        figures={figures()}
        month={periodOf("2026-09-01", "2026-09-30")}
      />
    );
    moveTo("home-month", 4);
    expect(card("home-month").textContent).toContain("Até 05/09");
    expect(card("home-month").textContent).not.toContain("Até 30/09");
    expect(slider("home-month").getAttribute("aria-valuetext")).toContain(
      "Até 05/09"
    );
  });

  it("trocar de período larga o dia lido: os cartões voltam ao período inteiro", () => {
    const value = figures();
    const view = render(
      <KpiCards figures={value} month={periodOf("2026-09-01", "2026-09-30")} />
    );
    moveTo("home-month", 4);
    view.rerender(
      <KpiCards figures={value} month={periodOf("2026-08-01", "2026-08-31")} />
    );
    expect(slider("home-month").value).toBe(slider("home-month").max);
    expect(card("home-month").textContent).not.toContain("Até ");
  });
});

describe("a cor da linha do Resultado", () => {
  const lineOf = (id: string) =>
    card(id).querySelector("[data-line]")?.getAttribute("data-line");

  it("é vermelha com o resultado abaixo de zero", () => {
    render(<KpiCards figures={figures({ result: "-5.00" })} />);
    expect(lineOf("home-result")).toBe("var(--destructive)");
  });

  it("é a do resultado com ele acima de zero", () => {
    render(<KpiCards figures={figures()} />);
    expect(lineOf("home-result")).toBe("var(--chart-result)");
  });
});

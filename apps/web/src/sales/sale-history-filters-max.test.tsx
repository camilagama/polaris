// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PHONE_QUERY } from "@/lib/breakpoints";
import { FilterBar } from "@/ui/filter-bar";
import { HistoryFiltersBar, historyFields } from "./sale-history-filters";
import { emptyHistoryFilters, HISTORY_QUERY_MAX } from "./sale-history-model";

const noop = () => undefined;

function matchMediaOf(phone: boolean) {
  return (query: string) => ({
    addEventListener: () => undefined,
    matches: phone && query === PHONE_QUERY,
    removeEventListener: () => undefined,
  });
}

beforeEach(() => {
  vi.stubGlobal("matchMedia", matchMediaOf(false));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("os filtros de texto do Histórico param no tamanho que a busca usa", () => {
  it("Cliente e Produto vendido levam o HISTORY_QUERY_MAX", () => {
    const fields = historyFields(false);
    for (const id of ["customer", "query"]) {
      expect(fields.find((field) => field.id === id)).toMatchObject({
        maxLength: HISTORY_QUERY_MAX,
      });
    }
    expect(HISTORY_QUERY_MAX).toBe(100);
  });

  it.each([
    ["customer", "Cliente"],
    ["query", "Produto vendido"],
  ])("o campo de %s no editor da pílula tem maxLength=100", (id, label) => {
    render(
      <HistoryFiltersBar
        filters={{ ...emptyHistoryFilters, [id]: "x" }}
        offline={false}
        onChange={noop}
        onClearAll={noop}
      />
    );
    fireEvent.click(
      screen.getByRole("button", { name: `${label}: x, editar` })
    );
    const input = screen.getByRole("textbox", { name: label });
    expect(input.getAttribute("maxlength")).toBe(String(HISTORY_QUERY_MAX));
  });
});

describe("no celular o editor é o Dialog e o campo também para em 100", () => {
  it.each([
    ["customer", "Cliente"],
    ["query", "Produto vendido"],
  ])("o campo de %s", (id, label) => {
    vi.stubGlobal("matchMedia", matchMediaOf(true));
    render(
      <HistoryFiltersBar
        filters={{ ...emptyHistoryFilters, [id]: "x" }}
        offline={false}
        onChange={noop}
        onClearAll={noop}
      />
    );
    fireEvent.click(
      screen.getByRole("button", { name: `${label}: x, editar` })
    );
    expect(screen.getByRole("dialog")).toBeTruthy();
    const input = screen.getByRole("textbox", { name: label });
    expect(input.getAttribute("maxlength")).toBe(String(HISTORY_QUERY_MAX));
  });
});

describe("a barra de filtros sem maxLength", () => {
  it("não põe o atributo no campo de texto", () => {
    render(
      <FilterBar
        fields={[{ id: "cliente", label: "Cliente", type: "text" }]}
        label="Filtrar"
        onChange={noop}
        value={[{ fieldId: "cliente", value: "x" }]}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Cliente: x, editar" }));
    expect(
      screen.getByRole("textbox", { name: "Cliente" }).hasAttribute("maxlength")
    ).toBe(false);
  });
});

// @vitest-environment happy-dom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PendingSale } from "../offline/sale-confirm";
import {
  OfflineSaleNotice,
  SavedSaleRow,
  SavedSalesCard,
  savedSaleLines,
} from "./offline-sale-panels";
import type { QueuedSaleView } from "./sale-form-model";

const queue = vi.hoisted(() => ({ sales: [] as PendingSale[] }));

vi.mock("./pending-sales", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./pending-sales")>()),
  usePendingSales: () => queue.sales,
}));

const pending = (
  commandId: string,
  overrides: Partial<PendingSale> = {}
): PendingSale => ({
  code: null,
  commandId,
  lineCount: 1,
  occurredAt: "2026-10-23T15:30:00.000Z",
  state: "pending",
  totalDue: "130.00",
  unitCount: 1,
  ...overrides,
});

const kept = (commandId: string): QueuedSaleView => ({
  commandId,
  stockWarnings: [],
  totalDue: "R$ 45,00",
});

const JUST_KEPT = "Venda guardada neste aparelho.";
const RESOLVE = "Resolver em Pendências";

function row(sale: PendingSale) {
  const [line] = savedSaleLines([sale], null);
  return render(<ul>{line ? <SavedSaleRow line={line} /> : null}</ul>);
}

beforeEach(() => {
  queue.sales = [];
});

afterEach(cleanup);

describe("os caminhos até as Pendências", () => {
  it("o aviso de sem conexão leva às Pendências", () => {
    render(<OfflineSaleNotice />);

    expect(
      screen.getByRole("link", { name: "Pendências" }).getAttribute("href")
    ).toBe("/attention");
  });

  it("o cartão das guardadas leva às Pendências", () => {
    queue.sales = [pending("a")];
    render(<SavedSalesCard workspace={null} />);

    expect(
      screen
        .getByRole("link", { name: "Acompanhar em Pendências" })
        .getAttribute("href")
    ).toBe("/attention");
  });
});

describe("o estado de cada venda guardada", () => {
  it.each(["needs_attention", "rejected"] as const)(
    "%s: a linha oferece Resolver em Pendências",
    (state) => {
      row(pending("a", { state }));

      expect(screen.getByRole("link", { name: RESOLVE })).toBeTruthy();
    }
  );

  it.each(["pending", "syncing"] as const)(
    "%s: não há o que resolver",
    (state) => {
      row(pending("a", { state }));

      expect(screen.queryByRole("link", { name: RESOLVE })).toBeNull();
    }
  );

  it("uma parte com método que esta versão não conhece aparece como Outro", () => {
    row(pending("a", { partMethods: ["pix", ""] }));

    expect(screen.getByText("Pix + Outro")).toBeTruthy();
  });

  it("com dois itens sem cobertura, o aviso fala no plural", () => {
    render(
      <SavedSalesCard
        justSaved={{
          ...kept("b"),
          stockWarnings: ["Camiseta: falta.", "Boné: falta."],
        }}
        workspace={null}
      />
    );

    expect(screen.getByRole("note").textContent).toContain(
      "parece não cobrir estes itens"
    );
  });
});

describe("a venda recém-guardada no cartão, enquanto a fila anda", () => {
  const lines = () => screen.getAllByRole("listitem");

  it("ainda na fila, segue destacada como recém-guardada", () => {
    queue.sales = [pending("b")];
    render(<SavedSalesCard justSaved={kept("b")} workspace={null} />);

    expect(screen.getByRole("status").textContent).toContain(JUST_KEPT);
  });

  it("aceita pelo servidor, sai do cartão e o cartão some se era a única", () => {
    const justSaved = kept("b");
    queue.sales = [pending("b")];
    const view = render(
      <SavedSalesCard justSaved={justSaved} workspace={null} />
    );
    expect(lines()).toHaveLength(1);

    queue.sales = [];
    view.rerender(<SavedSalesCard justSaved={justSaved} workspace={null} />);

    expect(view.container.textContent).toBe("");
  });

  it("aceita pelo servidor, sai e as outras da fila ficam", () => {
    const justSaved = kept("b");
    queue.sales = [pending("a", { totalDue: "10.00" }), pending("b")];
    const view = render(
      <SavedSalesCard justSaved={justSaved} workspace={null} />
    );
    expect(lines()).toHaveLength(2);

    queue.sales = [pending("a", { totalDue: "10.00" })];
    view.rerender(<SavedSalesCard justSaved={justSaved} workspace={null} />);

    expect(lines()).toHaveLength(1);
    expect(screen.queryByText(JUST_KEPT)).toBeNull();
    expect(lines()[0]?.textContent).toContain("10,00");
  });

  it("a segunda venda guardada aparece antes de a fila ser lida de novo", () => {
    queue.sales = [pending("a")];
    const view = render(
      <SavedSalesCard justSaved={kept("a")} workspace={null} />
    );

    view.rerender(<SavedSalesCard justSaved={kept("b")} workspace={null} />);

    expect(lines()).toHaveLength(2);
    expect(within(lines()[0] as HTMLElement).getByText(JUST_KEPT)).toBeTruthy();
  });
});

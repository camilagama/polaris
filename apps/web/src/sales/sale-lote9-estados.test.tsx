// @vitest-environment happy-dom
import { cleanup, render, screen, within } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SavedSaleRow } from "./offline-sale-panels";
import { failSubmission, requestDiscard } from "./sale-form-model";
import { SaleStatusBadges } from "./sale-history-list";
import { SummaryPanel } from "./sale-summary-panel";
import { VariantSearch } from "./sale-variant-picker";

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

afterEach(cleanup);

const NOOP = () => undefined;
const VARIANTES = /variantes/i;
const RETRY = /Tentar novamente/;

const evaluation = {
  dateText: "agora",
  errors: {},
  feePreview: null,
  methodText: "Pix",
  profileText: "Sem perfil",
  summary: null,
} as never;

const locked = () => failSubmission(new Error("sem resposta"), []);

function renderSummary(
  submission: ReturnType<typeof locked>,
  onKeepOnDevice: (() => void) | null = NOOP
) {
  render(
    <SummaryPanel
      errors={{}}
      evaluation={evaluation}
      offline={false}
      onDiscardCancel={NOOP}
      onDiscardConfirm={NOOP}
      onDiscardRequest={NOOP}
      onKeepOnDevice={onKeepOnDevice ?? undefined}
      onRefresh={NOOP}
      showRequired={false}
      submission={submission}
      summary={null}
    />
  );
  return screen.getByRole("alert");
}

describe("VEN-50: o aviso de venda sem resposta do servidor", () => {
  it("tem o título Venda não confirmada e uma frase só", () => {
    const alert = renderSummary(locked());
    expect(alert.querySelector('[data-slot="alert-title"]')?.textContent).toBe(
      "Venda não confirmada"
    );
    expect(alert.querySelectorAll("p")).toHaveLength(1);
    expect(alert.querySelector("p")?.textContent).toBe(
      "Pode já ter sido registrada. Tentar novamente não duplica."
    );
  });

  it("não repete a explicação longa nem aponta para o rótulo do botão de baixo", () => {
    const text = renderSummary(locked()).textContent ?? "";
    expect(text).not.toContain("Sem resposta do servidor");
    expect(text).not.toContain("toque em");
    expect(text).not.toContain("Repetir é seguro");
  });

  it("as duas saídas são botões discretos, sem contorno", () => {
    const alert = renderSummary(locked());
    const buttons = within(alert).getAllByRole("button");
    expect(buttons.map((button) => button.textContent)).toEqual([
      "Guardar esta venda neste aparelho",
      "Descartar e começar outra venda",
    ]);
    for (const button of buttons) {
      expect(button.className).toContain("hover:bg-accent");
      expect(button.className).not.toContain("border-input");
    }
  });

  it("sem como guardar no aparelho, só resta descartar", () => {
    const alert = renderSummary(locked(), null);
    expect(
      within(alert)
        .getAllByRole("button")
        .map((button) => button.textContent)
    ).toEqual(["Descartar e começar outra venda"]);
  });

  it("o motivo de não ter guardado no aparelho aparece acima da frase fixa", () => {
    const base = locked();
    if (base.phase !== "locked") {
      throw new Error("a tentativa devia estar travada");
    }
    const alert = renderSummary({
      ...base,
      failure: { ...base.failure, keepReason: "Não deu para guardar." },
    });
    const lines = [...alert.querySelectorAll("p")].map((p) => p.textContent);
    expect(lines).toEqual([
      "Não deu para guardar.",
      "Pode já ter sido registrada. Tentar novamente não duplica.",
    ]);
  });

  it("a pergunta de descartar mantém o título", () => {
    const alert = renderSummary(requestDiscard(locked()));
    expect(alert.textContent).toContain("Venda não confirmada");
    expect(
      within(alert).getByRole("button", { name: "Manter venda" })
    ).toBeTruthy();
  });
});

describe("VEN-53 e VEN-54: o seletor de variantes", () => {
  const search = (localSearch: () => Promise<never>) =>
    render(
      <VariantSearch
        autoFocus
        error={undefined}
        id="item-1"
        localSearch={localSearch}
        onPick={NOOP}
        organizationId="org"
      />
    );

  it("loja sem produto usa o estado vazio com título e o botão Cadastrar produto", async () => {
    search(() => Promise.resolve({ entries: [], more: false }) as never);
    const region = await screen.findByRole("region", {
      name: "Cadastre um produto para vender.",
    });
    expect(region.hasAttribute("data-empty-state")).toBe(true);
    const link = within(region).getByRole("link", {
      name: "Cadastrar produto",
    });
    expect(link.getAttribute("href")).toBe("/products?novo=1");
    expect(region.querySelector("[data-slot='empty-icon']")).not.toBeNull();
  });

  it("erro da busca tem a linha de erro com ícone dos campos e o botão de repetir", async () => {
    search(() => Promise.reject(new Error("falhou")));
    const error = await screen.findByText(VARIANTES, {
      selector: '[data-slot="field-error"] *',
    });
    const line = error.closest('[data-slot="field-error"]');
    expect(line?.querySelector("svg")).not.toBeNull();
    expect(line?.className).toContain("text-destructive");
    expect(screen.getByRole("button", { name: RETRY })).toBeTruthy();
  });
});

describe("VEN-55: venda guardada sem valor", () => {
  const line = (totalText: string | null) =>
    renderToStaticMarkup(
      <SavedSaleRow
        line={{
          commandId: "c",
          count: null,
          justSaved: false,
          occurredAt: "2026-10-23T15:30:00.000Z",
          partsText: null,
          state: "pending",
          stockWarnings: [],
          totalText,
        }}
      />
    );

  it("usa a peça de valor desconhecido do Resumo", () => {
    const markup = line(null);
    expect(markup).toContain("Valor indisponível");
    expect(markup).toContain("border-dashed");
    expect(markup).toContain("italic");
    expect(markup).not.toContain("valor indisponível");
  });

  it("com valor, mostra o dinheiro e não a peça", () => {
    const markup = line("R$ 130,00");
    expect(markup).not.toContain("Valor indisponível");
  });
});

describe("VEN-58: o selo de contorno no escuro", () => {
  it("Retroativa e o estado em contorno usam a borda de controle, que não some no escuro", () => {
    const markup = renderToStaticMarkup(
      <>
        <SaleStatusBadges
          backdated
          returnsBadge={null}
          statusLabel="Confirmada"
          statusTone="confirmed"
        />
        <SaleStatusBadges
          returnsBadge={null}
          statusLabel="Cancelada"
          statusTone="cancelled"
        />
      </>
    );
    const badges = [
      ...markup.matchAll(/<span[^>]*data-slot="badge"[^>]*>([^<]*)<\/span>/g),
    ];
    expect(badges.map((match) => match[1])).toEqual([
      "Confirmada",
      "Retroativa",
      "Cancelada",
    ]);
    expect(badges[0]?.[0]).toContain("border-input");
    expect(badges[1]?.[0]).toContain("border-input");
    expect(badges[2]?.[0]).not.toContain("border-input");
  });
});

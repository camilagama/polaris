import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { FeePreview, SaleEvaluation } from "./sale-form-model";

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

const { FeePreviewDetails, SubmitBar, SummaryPanel } = await import(
  "./sale-summary-panel"
);
const { idleSubmission } = await import("./sale-form-model");

const noop = () => undefined;

const WITHOUT_PROFILE: FeePreview = {
  anticipation: { text: "não se aplica", tone: "not_applicable" },
  feeCents: null,
  processing: { text: "desconhecida", tone: "unknown" },
  profileText: "Sem perfil de pagamento",
  ruleMatched: false,
  ruleText: "Sem perfil — nenhuma regra aplicada",
  settlementText: "prazo desconhecido",
  withoutProfile: true,
};

describe("a prévia de taxas sem perfil, no Resumo", () => {
  const html = renderToStaticMarkup(
    <FeePreviewDetails preview={WITHOUT_PROFILE} />
  );

  it("vira uma frase só, sem selos nem linhas", () => {
    expect(html).toContain("Sem perfil: taxas e prazo desconhecidos.");
    expect(html).not.toContain("<dl");
    expect(html).not.toContain("Antecipação");
    expect(html).not.toContain("Prévia de taxas e prazo");
    expect(html).not.toContain("italic");
  });

  it("a frase fica na região viva, que existe também antes de haver prévia", () => {
    expect(html).toContain('aria-live="polite"');
  });
});

describe("o botão do Resumo da venda vazia", () => {
  const evaluation = {
    dateText: "",
    feePreview: null,
    methodChosen: false,
    occurredAtOverride: null,
    profileChosen: false,
    split: null,
  } as unknown as SaleEvaluation;
  const panel = (empty: boolean) =>
    renderToStaticMarkup(
      <SummaryPanel
        empty={empty}
        errors={{}}
        evaluation={evaluation}
        offline={false}
        onDiscardCancel={noop}
        onDiscardConfirm={noop}
        onDiscardRequest={noop}
        onKeepOnDevice={undefined}
        onRefresh={noop}
        showRequired={false}
        submission={idleSubmission}
        summary={null}
      />
    );

  it("sem item fica aria-disabled e lê o motivo", () => {
    const html = panel(true);
    expect(html).toContain('aria-disabled="true"');
    expect(html).toContain('aria-describedby="sale-empty-note"');
    expect(html).toContain(
      'id="sale-empty-note">Escolha um item para poder confirmar a venda.'
    );
  });

  it("com item, o botão é o de sempre", () => {
    const html = panel(false);
    expect(html).not.toContain(`aria-disabled="`);
    expect(html).not.toContain("sale-empty-note");
  });
});

describe("o total da barra e o do Resumo", () => {
  it("a barra escreve o total com o mesmo corte do Resumo: R$ e centavos menores", () => {
    const html = renderToStaticMarkup(
      <SubmitBar
        balance={null}
        offline={false}
        submission={idleSubmission}
        summary={{
          lines: [],
          rows: [
            {
              key: "total-due",
              label: "Total devido",
              tone: "total",
              value: "R$ 3.630,50",
            },
          ],
          totalDue: "R$ 3.630,50",
        }}
      />
    );
    expect(html).toContain("data-money-currency");
    expect(html).toContain("data-money-cents");
  });
});

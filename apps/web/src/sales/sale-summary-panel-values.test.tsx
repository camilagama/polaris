// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type FeePreview,
  idleSubmission,
  type SaleEvaluation,
  type SplitEvaluation,
} from "./sale-form-model";
import { SummaryPanel } from "./sale-summary-panel";

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

const NOOP = () => undefined;
const FORMULA = "R$ 0,50 + 2,99% do total devido";
const UNKNOWN_TERM = "desconhecido, não é zero";
const SEE_FEES = "Ver taxas e prazo";
const PART_1 = /^Parte 1$/;
const PART_2 = /^Parte 2$/;

const PREVIEW: FeePreview = {
  anticipation: { text: "não se aplica", tone: "not_applicable" },
  feeCents: 438n,
  processing: {
    breakdown: { amount: "R$ 4,38", formula: FORMULA },
    text: `R$ 4,38 (${FORMULA})`,
    tone: "known",
  },
  profileText: "Maquininha",
  settlementText: "30 dias",
  withoutProfile: false,
};

const SPLIT: SplitEvaluation = {
  balance: null,
  feesTotal: { text: "R$ 7,15", tone: "known" },
  mismatchKey: null,
  partPreviews: [
    { ...PREVIEW, anticipation: { text: "R$ 1,23", tone: "known" } },
    { ...PREVIEW, profileText: "Link de pagamento" },
  ],
  parts: [
    { amountText: "R$ 100,00", methodText: "Pix", support: null, title: "Pix" },
    {
      amountText: "R$ 200,00",
      methodText: "Dinheiro",
      support: null,
      title: "Dinheiro",
    },
  ],
  totalChangedNotice: null,
};

function renderSummary(
  evaluation: Partial<SaleEvaluation> = {},
  errors: Record<string, string> = {}
) {
  render(
    <SummaryPanel
      errors={errors}
      evaluation={
        {
          dateText: "agora",
          errors: {},
          feePreview: null,
          methodChosen: false,
          methodText: "",
          occurredAtOverride: null,
          profileChosen: false,
          profileText: "",
          split: null,
          ...evaluation,
        } as unknown as SaleEvaluation
      }
      offline={false}
      onDiscardCancel={NOOP}
      onDiscardConfirm={NOOP}
      onDiscardRequest={NOOP}
      onKeepOnDevice={undefined}
      onRefresh={NOOP}
      showRequired={false}
      submission={idleSubmission}
      summary={null}
    />
  );
}

const badgeOf = (text: string) =>
  screen.getByText(text).closest('[data-slot="badge"]');

afterEach(cleanup);

describe("os valores da prévia no Resumo", () => {
  it("a taxa com percentual mostra o valor em cima e a conta embaixo, cada um no seu lugar", () => {
    renderSummary({ feePreview: PREVIEW });
    const shown = document.body.textContent?.replaceAll("\u00a0", " ") ?? "";
    expect(shown).toContain(`R$ 4,38${FORMULA}`);
    expect(shown).not.toContain("R$ 4,38 (");
  });

  it("o prazo desconhecido vem marcado como desconhecido, e o conhecido não", () => {
    renderSummary({
      feePreview: { ...PREVIEW, settlementText: UNKNOWN_TERM },
    });
    expect(badgeOf(UNKNOWN_TERM)).not.toBeNull();
    cleanup();
    renderSummary({ feePreview: PREVIEW });
    expect(badgeOf("30 dias")).toBeNull();
  });

  it("a recusa do total aparece no Resumo", () => {
    renderSummary({}, { totals: "O total passa do limite." });
    expect(screen.getByRole("alert").textContent).toBe(
      "O total passa do limite."
    );
  });
});

describe("o Resumo da venda em duas partes", () => {
  it("mostra a soma das taxas das duas partes", () => {
    renderSummary({ split: SPLIT });
    expect(screen.getByText("Taxas das duas partes")).toBeTruthy();
    expect(screen.getByText("R$ 7,15")).toBeTruthy();
  });

  it("não repete a linha Pagamento: cada parte já diz o método", () => {
    renderSummary({
      methodChosen: true,
      methodText: "Pix + Dinheiro",
      split: SPLIT,
    });
    expect(screen.queryByText("Pagamento", { exact: true })).toBeNull();
    expect(screen.queryByText("Pix + Dinheiro")).toBeNull();
  });

  it("Ver taxas e prazo abre as duas partes, e só a que antecipa tem a linha Antecipação", async () => {
    const user = userEvent.setup();
    renderSummary({ split: SPLIT });
    await user.click(screen.getByRole("button", { name: SEE_FEES }));
    const first = screen.getByRole("heading", { name: PART_1 }).parentElement;
    const second = screen.getByRole("heading", { name: PART_2 }).parentElement;
    expect(first?.textContent).toContain("Antecipação");
    expect(first?.textContent).toContain("R$ 1,23");
    expect(second?.textContent).toContain("Link de pagamento");
    expect(second?.textContent).not.toContain("Antecipação");
  });
});

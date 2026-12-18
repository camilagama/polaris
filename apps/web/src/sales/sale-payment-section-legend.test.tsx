// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  addAdjustment,
  type CatalogView,
  type ChoiceOption,
  createBlankSaleForm,
  type SaleFormState,
  selectPaymentMethod,
} from "./sale-form-model";
import { PaymentSection } from "./sale-payment-section";

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

const noop = () => undefined;
const PROFILES: readonly ChoiceOption[] = [{ id: "p1", label: "Maquininha" }];
const CATALOG: CatalogView = { kind: "ready", options: [] };
const BOTTOM_MARGIN = /^mb-/;
const OPEN_EXTRAS = /^Alterar/;
const DATE_LEGEND = /^Data e hora da venda/;
const ADJUSTMENTS_LEGEND = "Desconto, acréscimo ou frete";

function blankForm(): SaleFormState {
  let n = 0;
  return selectPaymentMethod(
    createBlankSaleForm(() => {
      n += 1;
      return `d${n}`;
    }),
    "pix"
  );
}

function renderSection(form: SaleFormState): void {
  render(
    <PaymentSection
      disabled={false}
      errors={{}}
      form={form}
      offline={false}
      onAcknowledgeReview={noop}
      onAddAdjustment={noop}
      onAdjustmentChange={noop}
      onAnticipationChange={noop}
      onDateChange={noop}
      onInstallmentPlanChange={noop}
      onInstallmentsChange={noop}
      onMethodChange={noop}
      onProfileChange={noop}
      onRemoveAdjustment={noop}
      onRetry={noop}
      profileOptions={PROFILES}
      profilesView={CATALOG}
      singlePaymentText=""
      split={{
        blocker: null,
        evaluation: null,
        handlers: {
          onAcknowledgeSecondReview: noop,
          onAction: noop,
          onEnd: noop,
          onFirstAmountChange: noop,
          onSecondAmountChange: noop,
          onSecondAnticipationChange: noop,
          onSecondInstallmentPlanChange: noop,
          onSecondInstallmentsChange: noop,
          onSecondMethodChange: noop,
          onSecondProfileChange: noop,
          onStart: noop,
        },
      }}
      timezone="America/Sao_Paulo"
    />
  );
  const open = screen.queryByRole("button", { name: OPEN_EXTRAS });
  if (open !== null) {
    fireEvent.click(open);
  }
}

function legendOf(name: string | RegExp): HTMLElement {
  const legend = screen
    .getAllByRole("group", { name })
    .map((group) => group.querySelector(":scope > legend"))
    .find((element) => element !== null);
  if (!(legend instanceof HTMLElement)) {
    throw new Error("legend expected");
  }
  return legend;
}

function marginClasses(legend: HTMLElement): string[] {
  return [...legend.classList].filter((name) => BOTTOM_MARGIN.test(name));
}

afterEach(() => {
  cleanup();
});

describe("Alterar data e ajustes, o espaço entre o título do grupo e o que vem abaixo", () => {
  it("põe 12 px (mb-3) entre Data e hora da venda e o rótulo Dia", () => {
    renderSection(blankForm());
    const legend = legendOf(DATE_LEGEND);
    expect(marginClasses(legend)).toEqual(["mb-3"]);
    expect(legend.nextElementSibling?.textContent).toContain("Dia");
  });

  it("põe 12 px (mb-3) entre Desconto, acréscimo ou frete e o primeiro ajuste", () => {
    renderSection(addAdjustment(blankForm(), "a1"));
    const legend = legendOf(ADJUSTMENTS_LEGEND);
    expect(marginClasses(legend)).toEqual(["mb-3"]);
    expect(legend.nextElementSibling?.textContent).toContain("Ajuste 1");
  });

  it("põe 12 px (mb-3) entre Desconto, acréscimo ou frete e a frase sem ajuste", () => {
    renderSection(blankForm());
    const legend = legendOf(ADJUSTMENTS_LEGEND);
    expect(marginClasses(legend)).toEqual(["mb-3"]);
    expect(legend.nextElementSibling?.textContent).toBe(
      "Nenhum ajuste nesta venda."
    );
  });
});

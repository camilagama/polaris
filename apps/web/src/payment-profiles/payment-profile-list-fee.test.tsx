// @vitest-environment happy-dom
import type {
  PaymentFeeConfigurationReadModel,
  PaymentProfileReadModel,
} from "@polaris/contracts";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { PaymentProfileList } from "./payment-profile-list";

const AT = "2026-10-30T12:00:00.000Z";
const NO_FEE: PaymentFeeConfigurationReadModel = {
  fixedAmount: null,
  mode: "none",
  percentage: null,
};

function profileWith(
  processingFee: PaymentFeeConfigurationReadModel
): PaymentProfileReadModel {
  return {
    archivedAt: null,
    createdAt: AT,
    id: "0199c2d0-0000-7000-8000-000000000001",
    name: "Maquininha",
    organizationId: "0199c2d0-0000-7000-8000-00000000a001",
    rules: [
      {
        anticipationFee: NO_FEE,
        expectedSettlementDays: 1,
        id: "0199c2d0-0000-7000-8000-000000000002",
        installmentPlan: null,
        installments: null,
        method: "debit_card",
        processingFee,
      },
    ],
    status: "active",
    updatedAt: AT,
    version: 1,
  };
}

const none = () => undefined;

function feeValue(fee: PaymentFeeConfigurationReadModel): HTMLElement {
  const view = render(
    <PaymentProfileList
      hasAnyProfile
      includeArchived={false}
      loadError={null}
      loading={false}
      notLoaded={false}
      onChangeLifecycle={none}
      onEdit={none}
      onIncludeArchivedChange={none}
      onRetry={none}
      online
      pending={false}
      profiles={[profileWith(fee)]}
    />
  );
  const label = [...view.container.querySelectorAll("dt")].find(
    (term) => term.textContent === "Processamento"
  );
  const value = label?.nextElementSibling;
  if (!(value instanceof HTMLElement)) {
    throw new Error("a linha da taxa não apareceu");
  }
  return value;
}

describe("PaymentProfileList, the percentage of a fee in mono", () => {
  afterEach(cleanup);

  it("writes the percentage as a Figure beside the amount, with the same words", () => {
    const value = feeValue({
      fixedAmount: "0.50",
      mode: "fixed_and_percentage",
      percentage: "2.99",
    });
    expect(value.textContent).toBe("R$ 0,50 + 2,99%");
    const figures = value.querySelectorAll("[data-figure]");
    expect(figures).toHaveLength(1);
    expect(figures[0]?.textContent).toBe("2,99%");
    expect(figures[0]?.className).toContain("font-mono");
    expect(figures[0]?.className).toContain("tabular-nums");
  });

  it("writes a percentage alone as a Figure", () => {
    const value = feeValue({
      fixedAmount: null,
      mode: "percentage",
      percentage: "3",
    });
    expect(value.textContent).toBe("3%");
    expect(value.querySelector("[data-figure]")?.textContent).toBe("3%");
  });

  it("keeps a fixed amount alone with no Figure", () => {
    const value = feeValue({
      fixedAmount: "0.50",
      mode: "fixed",
      percentage: null,
    });
    expect(value.textContent).toBe("R$ 0,50");
    expect(value.querySelector("[data-figure]")).toBeNull();
  });

  it("keeps the unknown fee and the none fee as plain words", () => {
    const unknown = feeValue({
      fixedAmount: null,
      mode: "unknown",
      percentage: null,
    });
    expect(unknown.textContent).toBe("desconhecida (não é zero)");
    expect(unknown.querySelector("[data-figure]")).toBeNull();
    cleanup();
    const noFee = feeValue(NO_FEE);
    expect(noFee.textContent).toBe("nenhuma");
    expect(noFee.querySelector("[data-figure]")).toBeNull();
  });
});

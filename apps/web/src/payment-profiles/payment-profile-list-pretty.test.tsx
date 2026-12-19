// @vitest-environment happy-dom
import type { PaymentProfileReadModel } from "@polaris/contracts";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { PaymentProfileList } from "./payment-profile-list";

const AT = "2026-10-30T12:00:00.000Z";

const PROFILE: PaymentProfileReadModel = {
  archivedAt: null,
  createdAt: AT,
  id: "0199c2d0-0000-7000-8000-000000000001",
  name: "Maquininha",
  organizationId: "0199c2d0-0000-7000-8000-00000000a001",
  rules: [
    {
      anticipationFee: { fixedAmount: null, mode: "unknown", percentage: null },
      expectedSettlementDays: 1,
      id: "0199c2d0-0000-7000-8000-000000000002",
      installmentPlan: null,
      installments: null,
      method: "debit_card",
      processingFee: { fixedAmount: null, mode: "none", percentage: null },
    },
  ],
  status: "active",
  updatedAt: AT,
  version: 1,
};

const none = () => undefined;

function anticipationValue(): { group: HTMLElement; value: HTMLElement } {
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
      online
      onRetry={none}
      pending={false}
      profiles={[PROFILE]}
    />
  );
  const term = [...view.container.querySelectorAll("dt")].find(
    (candidate) => candidate.textContent === "Antecipação"
  );
  const group = term?.parentElement;
  const value = term?.nextElementSibling?.firstElementChild;
  if (!(group instanceof HTMLElement && value instanceof HTMLElement)) {
    throw new Error("o valor da antecipação não apareceu");
  }
  return { group, value };
}

describe("PaymentProfileList, the unknown anticipation fee", () => {
  afterEach(cleanup);

  it("keeps the warning look and puts text-pretty on the block that holds the lines", () => {
    const { group, value } = anticipationValue();
    expect(value.textContent).toBe("desconhecida, não é zero");
    expect(group.className.split(" ")).toContain("text-pretty");
    expect(value.className.split(" ")).not.toContain("text-pretty");
    expect(value.className.split(" ")).toEqual(
      expect.arrayContaining([
        "border-warning/50",
        "border-b",
        "border-dashed",
        "text-warning",
        "italic",
      ])
    );
  });
});

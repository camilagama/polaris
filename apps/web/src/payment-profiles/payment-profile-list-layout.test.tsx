// @vitest-environment happy-dom
import type { PaymentProfileReadModel } from "@polaris/contracts";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { PaymentProfileList } from "./payment-profile-list";

const AT = "2026-10-30T12:00:00.000Z";
const NO_FEE = { fixedAmount: null, mode: "none", percentage: null } as const;

const PROFILE: PaymentProfileReadModel = {
  archivedAt: null,
  createdAt: AT,
  id: "0199c2d0-0000-7000-8000-000000000001",
  name: "Maquininha",
  organizationId: "0199c2d0-0000-7000-8000-00000000a001",
  rules: [
    {
      anticipationFee: NO_FEE,
      expectedSettlementDays: 30,
      id: "0199c2d0-0000-7000-8000-000000000002",
      installmentPlan: "merchant",
      installments: 3,
      method: "credit_card",
      processingFee: NO_FEE,
    },
  ],
  status: "active",
  updatedAt: AT,
  version: 1,
};

const none = () => undefined;

function draw(profile: PaymentProfileReadModel) {
  return render(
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
      profiles={[profile]}
    />
  );
}

describe("PaymentProfileList, the rows of the rules", () => {
  afterEach(cleanup);

  it("keeps each part of a card rule's title whole, the dot opening the next part", () => {
    const { container } = draw(PROFILE);
    const title = container.querySelector("li li p");
    const parts = [...(title?.querySelectorAll("span") ?? [])];
    expect(parts.map((part) => part.textContent)).toEqual([
      "Cartão de crédito",
      "· 3x",
      "· lojista",
    ]);
    expect(
      parts.every((part) => part.className.includes("whitespace-nowrap"))
    ).toBe(true);
    expect(title?.textContent).toBe("Cartão de crédito · 3x · lojista");
  });

  it.each([
    ["credit_card", "issuer", "Cartão de crédito · 3x · emissor"],
    ["pix", null, "Pix"],
  ] as const)(
    "titles a %s rule with the plan %s as %s",
    (method, installmentPlan, expected) => {
      const { container } = draw({
        ...PROFILE,
        rules: PROFILE.rules.map((rule) => ({
          ...rule,
          installmentPlan,
          method,
        })),
      });
      expect(container.querySelector("li li p")?.textContent).toBe(expected);
    }
  );

  it("writes the term in days as a Figure, with the word beside it", () => {
    const { container } = draw(PROFILE);
    const term = [...container.querySelectorAll("dt")].find(
      (label) => label.textContent === "Recebimento"
    )?.nextElementSibling;
    expect(term?.textContent).toBe("30 dias");
    expect(term?.querySelector("[data-figure]")?.textContent).toBe("30");
  });

  it("separates the rules by lines of the row, with no card inside the row", () => {
    const { container } = draw(PROFILE);
    expect(container.querySelector('[data-slot="inset-block"]')).toBeNull();
    const rules = container.querySelector("li ul");
    expect(rules?.className).toContain("divide-y");
    expect(rules?.className).toContain("basis-full");
  });

  it("puts Restaurar under the name and the badge below 640 px, and keeps the badge beside the name from there", () => {
    const { container } = draw({ ...PROFILE, status: "archived" });
    const header = container.querySelector("li > div");
    expect(header?.className).toContain("flex-col min-[40rem]:flex-row");
    const badge = container.querySelector('[data-slot="badge"]');
    expect(badge?.className).toContain("min-[40rem]:col-start-2");
    expect(badge?.className).toContain("min-[40rem]:row-start-1");
    expect(container.querySelector(".min-\\[40rem\\]\\:w-24")).toBeNull();
  });
});

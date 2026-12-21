import type { PaymentProfileReadModel } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import {
  createBlankSaleForm,
  isSaleFormDirty,
  NO_SALE_PRESET,
  parseLocalDateTime,
  reconcileProfileReload,
  type SaleFormState,
  type SalePreset,
  setFirstPartAmount,
  setSecondPartAmount,
  sharedProfileReview,
  startSplit,
  withdrawSalePreset,
} from "./sale-form-model";

const profileId = "44444444-4444-4444-8444-444444444444";
const NOTICE = "Revise a forma de receber.";

const profile = (version = 3): PaymentProfileReadModel => ({
  archivedAt: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  id: profileId,
  name: "Maquininha Aurora",
  organizationId: "org_1",
  rules: [],
  status: "active",
  updatedAt: "2026-01-01T00:00:00.000Z",
  version,
});

const blank = (): SaleFormState => createBlankSaleForm(() => "item-1");

describe("a sale form with only the anticipation asked for", () => {
  const preset = {
    method: "credit_card",
    profileChoice: "",
    profileVersion: null,
  } as const;
  const asked = (): SaleFormState => ({
    ...blank(),
    payment: {
      anticipationRequested: true,
      installmentPlan: "",
      installments: "",
      method: "credit_card",
    },
  });

  it("counts as changed by the person", () => {
    expect(isSaleFormDirty(asked(), preset)).toBe(true);
    expect(
      isSaleFormDirty(
        {
          ...asked(),
          payment: { ...asked().payment, anticipationRequested: false },
        },
        preset
      )
    ).toBe(false);
  });

  it("is kept when the preset it came with is withdrawn", () => {
    const form = asked();
    expect(
      withdrawSalePreset(form, preset, {
        method: "",
        profileChoice: "",
        profileVersion: null,
      })
    ).toBe(form);
  });
});

describe("withdrawing a preset from a form whose profile is not the preset's", () => {
  it("leaves the form as it is, review notice included", () => {
    const form: SaleFormState = {
      ...blank(),
      profile: { choice: "", reviewNotice: NOTICE, seenVersion: null },
    };
    const previous: SalePreset = {
      method: "",
      profileChoice: profileId,
      profileVersion: 3,
    };
    const next: SalePreset = NO_SALE_PRESET;
    expect(withdrawSalePreset(form, previous, next)).toBe(form);
  });
});

describe("the profile chosen before any version was seen", () => {
  it("is not flagged as changed by the next reload", () => {
    const form: SaleFormState = {
      ...blank(),
      profile: { choice: profileId, reviewNotice: null, seenVersion: null },
    };
    expect(reconcileProfileReload(form, [profile(7)])).toBe(form);
  });
});

describe("the review notice shared by the two parts", () => {
  it("needs a profile chosen in both parts, not two that are gone", () => {
    const base = startSplit(blank());
    const gone = { choice: "", reviewNotice: NOTICE, seenVersion: null };
    const form: SaleFormState = {
      ...base,
      profile: gone,
      split: base.split && {
        ...base.split,
        second: { ...base.split.second, profile: gone },
      },
    };
    expect(sharedProfileReview(form)).toBe(false);
    const chosen = { choice: profileId, reviewNotice: NOTICE, seenVersion: 3 };
    expect(
      sharedProfileReview({
        ...form,
        profile: chosen,
        split: form.split && {
          ...form.split,
          second: { ...form.split.second, profile: chosen },
        },
      })
    ).toBe(true);
  });
});

describe("the total seen when an amount of the split is typed", () => {
  const split = () => startSplit(blank());

  it("follows the total given with the first part", () => {
    const typed = setFirstPartAmount(split(), "10,00", "50.00");
    expect(typed.split?.totalSeen).toBe("50.00");
    expect(setFirstPartAmount(typed, "12,00", "60.00").split?.totalSeen).toBe(
      "60.00"
    );
    expect(setFirstPartAmount(typed, "12,00", null).split?.totalSeen).toBe(
      "50.00"
    );
  });

  it("follows the total given with the second part", () => {
    const typed = setSecondPartAmount(split(), "10,00", "50.00");
    expect(typed.split?.totalSeen).toBe("50.00");
    expect(setSecondPartAmount(typed, "12,00", "60.00").split?.totalSeen).toBe(
      "60.00"
    );
    expect(setSecondPartAmount(typed, "12,00", null).split?.totalSeen).toBe(
      "50.00"
    );
  });
});

describe("the date and time typed for a sale", () => {
  it("refuses seconds that roll over into the next minute", () => {
    expect(parseLocalDateTime("2026-05-10T10:30:75")).toEqual({
      kind: "invalid",
    });
    expect(parseLocalDateTime("2026-05-10T10:59:60")).toEqual({
      kind: "invalid",
    });
  });

  it("accepts the last second of a minute", () => {
    expect(parseLocalDateTime("2026-05-10T10:59:59").kind).toBe("ok");
  });
});

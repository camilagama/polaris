import { describe, expect, it } from "vitest";
import { languageTags } from "../../email-language-test-support";
import {
  type BillingNoticeEmail,
  renderBillingNoticeEmail,
} from "./billing-notice-email";
import type { BillingEmailStore } from "./content";

const STORE: BillingEmailStore = {
  appOrigin: "https://app.exemplo.app",
  name: "Loja Aurora",
  timeZone: "America/Sao_Paulo",
};

const PAID_AT = new Date("2026-10-29T15:00:00.000Z");
const PERIOD_END = new Date("2026-11-29T15:00:00.000Z");

const EMAILS: Record<BillingNoticeEmail["kind"], BillingNoticeEmail> = {
  access_ended: {
    endedAt: PAID_AT,
    kind: "access_ended",
    overLimit: null,
    store: STORE,
  },
  annual_renewal_reminder: {
    amount: "249.00",
    chargeOn: "2027-10-29",
    kind: "annual_renewal_reminder",
    method: "card",
    store: STORE,
  },
  charge_receipt: {
    amount: "24.90",
    kind: "charge_receipt",
    method: "card",
    paidAt: PAID_AT,
    periodEndsAt: PERIOD_END,
    refundUntil: null,
    store: STORE,
  },
  first_charge_failed: {
    amount: "24.90",
    cycleMonths: 1,
    kind: "first_charge_failed",
    store: STORE,
  },
  refund_confirmed: {
    amount: "24.90",
    kind: "refund_confirmed",
    store: STORE,
  },
  renewal_cancelled: {
    accessEndsAt: PERIOD_END,
    kind: "renewal_cancelled",
    phase: "pro",
    store: STORE,
  },
  renewal_failed: {
    accessEndsAt: PERIOD_END,
    amount: "24.90",
    kind: "renewal_failed",
    method: "card",
    milestone: "d0",
    store: STORE,
  },
  trial_charge_eve: {
    amount: "24.90",
    cycleMonths: 1,
    firstChargeOn: "2026-10-29",
    kind: "trial_charge_eve",
    method: "card",
    store: STORE,
  },
  trial_started: {
    amount: "24.90",
    cycleMonths: 1,
    firstChargeOn: "2026-10-29",
    kind: "trial_started",
    method: "card",
    store: STORE,
    today: "2026-10-22",
  },
};

describe("the language of the billing e-mails", () => {
  it.each(Object.entries(EMAILS))(
    "%s declares Portuguese, never English",
    async (_, email) => {
      const { html } = await renderBillingNoticeEmail(
        email,
        "suporte@exemplo.app"
      );
      const tags = languageTags(html);
      expect(tags.document).toContain('lang="pt-BR"');
      expect(tags.body).toContain('lang="pt-BR"');
      expect(tags.cell).toContain('lang="pt-BR"');
      expect(html).not.toContain('lang="en"');
    }
  );
});

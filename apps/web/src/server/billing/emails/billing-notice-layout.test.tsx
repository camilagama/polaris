import { describe, expect, it } from "vitest";
import {
  type BillingNoticeEmail,
  billingNoticeContent,
  renderBillingNoticeEmail,
} from "./billing-notice-email";
import type { BillingEmailStore } from "./content";

const SUPPORT = "suporte@exemplo.app";
const STORE: BillingEmailStore = {
  appOrigin: "https://dash.exemplo.app",
  name: "Loja Aurora",
  timeZone: "America/Sao_Paulo",
};

const RECEIPT: BillingNoticeEmail = {
  amount: "24.90",
  kind: "charge_receipt",
  method: "card",
  paidAt: new Date("2026-10-29T15:00:00.000Z"),
  periodEndsAt: new Date("2026-11-29T15:00:00.000Z"),
  refundUntil: null,
  store: STORE,
};

const ACCESS_ENDED: BillingNoticeEmail = {
  endedAt: new Date("2026-10-29T15:00:00.000Z"),
  kind: "access_ended",
  overLimit: null,
  // long enough for the subject to cut it, so the heading and the subject differ
  store: { ...STORE, name: "Ateliê de Cerâmica da Vovó Joana" },
};

const RE_H2 = /<h2[^>]*>([^<]*)<\/h2>/;
// the hidden line the inbox shows next to the subject
const RE_PREVIEW = /data-skip-in-text="true">([^<]*)/;

function visible(part: string): string {
  return part
    .replaceAll("<!-- -->", "")
    .replaceAll(/<[^>]*>/g, " ")
    .replaceAll(/\s+/g, " ")
    .replaceAll(" :", ":");
}

describe("the billing e-mail as it is rendered", () => {
  it("shows the heading of the notice, and the inbox line of the notice, each in its place", async () => {
    const rendered = await Promise.all(
      [RECEIPT, ACCESS_ENDED].map(async (email) => ({
        content: billingNoticeContent(email),
        html: (await renderBillingNoticeEmail(email, SUPPORT)).html,
        kind: email.kind,
      }))
    );
    for (const { content, html, kind } of rendered) {
      expect(content.heading, kind).not.toBe(content.preview);
      if (kind === "access_ended") {
        expect(content.heading).not.toBe(content.subject);
      }
      expect(RE_H2.exec(html)?.[1], kind).toBe(content.heading);
      expect(RE_PREVIEW.exec(html)?.[1], kind).toBe(content.preview);
    }
  });

  it("opens the receipt with the amount, the day of the payment and the store", async () => {
    const { html, text } = await renderBillingNoticeEmail(RECEIPT, SUPPORT);
    for (const part of [visible(html), visible(text)]) {
      expect(part).toContain(
        "Valor: R$ 24,90 Data: 29 de outubro de 2026 Loja: Loja Aurora"
      );
    }
  });
});

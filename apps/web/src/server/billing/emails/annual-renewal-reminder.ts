import { ANNUAL_RENEWAL_REMINDER_LEAD_DAYS } from "@polaris/domain/billing/notices";
import type { PlanMethod } from "@polaris/domain/billing/plan-view";
import {
  type BillingEmailStore,
  type BillingNoticeContent,
  openSubscription,
} from "./content";
import { amountText, calendarDay, methodText } from "./format";

/** The yearly renewal, `ANNUAL_RENEWAL_REMINDER_LEAD_DAYS` days ahead (Q-E1, ADR 0104, decision 7). */
export interface AnnualRenewalReminderEmail {
  amount: string;
  /** The day the renewal is charged (YYYY-MM-DD). */
  chargeOn: string;
  method: PlanMethod;
  store: BillingEmailStore;
}

/** "The text of E-B adjusted (amount, date and method)", as ADR 0104 asks. */
export function annualRenewalReminderContent(
  email: AnnualRenewalReminderEmail
): BillingNoticeContent {
  const { store } = email;
  const amount = amountText(email.amount);
  const date = calendarDay(email.chargeOn);
  const subject = `Em ${ANNUAL_RENEWAL_REMINDER_LEAD_DAYS} dias o Polaris Pro será renovado: ${amount}`;
  return {
    action: openSubscription(store),
    heading: subject,
    paragraphs: [
      `Em ${ANNUAL_RENEWAL_REMINDER_LEAD_DAYS} dias, ${date}, fazemos a renovação anual do Pro da loja ${store.name}: ${amount} por ano, ${methodText(email.method)}.`,
      "Quer continuar? Não precisa fazer nada. Quer parar? Cancele a renovação em Assinatura antes disso e nada será cobrado.",
    ],
    preview: `A renovação anual da loja ${store.name} é em ${ANNUAL_RENEWAL_REMINDER_LEAD_DAYS} dias.`,
    subject,
    summary: null,
  };
}

import type { BillingNoticeKind } from "@polaris/domain/billing/notices";
import type { ReactNode } from "react";
import {
  Body,
  Button,
  Container,
  Head,
  Heading,
  Html,
  Preview,
  render,
  Section,
  Text,
} from "react-email";
import { emailColors } from "../../email-colors.generated";
import { type AccessEndedEmail, accessEndedContent } from "./access-ended";
import {
  type AnnualRenewalReminderEmail,
  annualRenewalReminderContent,
} from "./annual-renewal-reminder";
import {
  type ChargeReceiptEmail,
  chargeReceiptContent,
} from "./charge-receipt";
import type { BillingEmailLink, BillingNoticeContent } from "./content";
import {
  type FirstChargeFailedEmail,
  firstChargeFailedContent,
} from "./first-charge-failed";
import {
  type RefundConfirmedEmail,
  refundConfirmedContent,
} from "./refund-confirmed";
import {
  type RenewalCancelledEmail,
  renewalCancelledContent,
} from "./renewal-cancelled";
import {
  type RenewalFailedEmail,
  renewalFailedContent,
} from "./renewal-failed";
import {
  type TrialChargeEveEmail,
  trialChargeEveContent,
} from "./trial-charge-eve";
import { type TrialStartedEmail, trialStartedContent } from "./trial-started";

/**
 * The e-mails of the billing cycle (ADR 0104, decision 7): one model per
 * kind, the same layout for all. React Email with no image, no pixel and no tracking parameter (AC-20); the colors of
 * `theme.css` (AC-17); the HTML and the plain text from the same element. Only the store's name, the plan, dates,
 * amounts, the kind of method and what to do (AC-10): nothing of the payer, of the card or of the provider.
 */

/** One e-mail to render: its kind and what its text reads. */
export type BillingNoticeEmail =
  | ({ kind: "access_ended" } & AccessEndedEmail)
  | ({ kind: "annual_renewal_reminder" } & AnnualRenewalReminderEmail)
  | ({ kind: "charge_receipt" } & ChargeReceiptEmail)
  | ({ kind: "first_charge_failed" } & FirstChargeFailedEmail)
  | ({ kind: "refund_confirmed" } & RefundConfirmedEmail)
  | ({ kind: "renewal_cancelled" } & RenewalCancelledEmail)
  | ({ kind: "renewal_failed" } & RenewalFailedEmail)
  | ({ kind: "trial_charge_eve" } & TrialChargeEveEmail)
  | ({ kind: "trial_started" } & TrialStartedEmail);

export function billingNoticeContent(
  email: BillingNoticeEmail
): BillingNoticeContent {
  switch (email.kind) {
    case "access_ended":
      return accessEndedContent(email);
    case "annual_renewal_reminder":
      return annualRenewalReminderContent(email);
    case "charge_receipt":
      return chargeReceiptContent(email);
    case "first_charge_failed":
      return firstChargeFailedContent(email);
    case "refund_confirmed":
      return refundConfirmedContent(email);
    case "renewal_cancelled":
      return renewalCancelledContent(email);
    case "renewal_failed":
      return renewalFailedContent(email);
    case "trial_charge_eve":
      return trialChargeEveContent(email);
    case "trial_started":
      return trialStartedContent(email);
    default:
      throw new RangeError("billing_notice_kind_unknown");
  }
}

/** Every kind that is still sent has a model (the test lists them against the domain's). */
export const BILLING_NOTICE_EMAIL_KINDS: readonly BillingNoticeKind[] = [
  "trial_started",
  "trial_charge_eve",
  "first_charge_failed",
  "renewal_failed",
  "access_ended",
  "charge_receipt",
  "renewal_cancelled",
  "refund_confirmed",
  "annual_renewal_reminder",
];

/**
 * Who supplies the Polaris, as in the Terms (AC-19). The complete corporate name is P48: it changes here and in the
 * Terms together, before the switch goes on in production.
 */
export const BILLING_EMAIL_SUPPLIER =
  "Polaris, um produto de Agência Summit, CNPJ 35.584.467/0001-00.";

/** The footer of every e-mail (AC-17, AC-19). */
export function billingEmailFooter(supportEmail: string): string[] {
  return [
    "Este é um aviso automático sobre a sua assinatura. O Polaris nunca pede a sua senha por e-mail.",
    `Dúvidas: responda este e-mail ou escreva para ${supportEmail}.`,
    BILLING_EMAIL_SUPPLIER,
  ];
}

export const paragraphStyle = {
  fontSize: "16px",
  lineHeight: "24px",
  overflowWrap: "anywhere",
} as const;
export const smallStyle = {
  fontSize: "14px",
  lineHeight: "21px",
  overflowWrap: "anywhere",
} as const;

export function ActionButton({ link }: { link: BillingEmailLink }) {
  return (
    <>
      <Button
        href={link.url}
        style={{
          backgroundColor: emailColors.primary,
          borderRadius: "4px",
          boxSizing: "border-box",
          color: emailColors.primaryForeground,
          display: "inline-block",
          fontSize: "16px",
          lineHeight: "24px",
          maxWidth: "100%",
          padding: "12px 20px",
          textDecoration: "none",
        }}
      >
        {link.label}
      </Button>
      <Text style={{ ...smallStyle, color: emailColors.foreground }}>
        Se o botão não funcionar, abra este endereço: {link.url}
      </Text>
    </>
  );
}

/** One frame for the billing and the tips e-mails, so the width and the long-word break of the heading cannot drift apart. */
export function NoticeEmailShell({
  children,
  heading,
  preview,
}: {
  children: ReactNode;
  heading: string;
  preview: string;
}) {
  return (
    <Html dir="ltr" lang="pt-BR">
      <Head />
      <Preview>{preview}</Preview>
      <Body
        dir="ltr"
        lang="pt-BR"
        style={{
          backgroundColor: emailColors.background,
          color: emailColors.foreground,
          fontFamily: "Arial, sans-serif",
          margin: 0,
          padding: "24px 12px",
        }}
      >
        <Container style={{ margin: "0 auto", maxWidth: "560px" }}>
          <Heading as="h1" style={{ fontSize: "22px", fontWeight: 600 }}>
            Polaris
          </Heading>
          <Heading
            as="h2"
            style={{
              fontSize: "18px",
              fontWeight: 600,
              lineHeight: "26px",
              overflowWrap: "anywhere",
            }}
          >
            {heading}
          </Heading>
          {children}
        </Container>
      </Body>
    </Html>
  );
}

function BillingNoticeLayout({
  content,
  supportEmail,
}: {
  content: BillingNoticeContent;
  supportEmail: string;
}) {
  return (
    <NoticeEmailShell heading={content.heading} preview={content.preview}>
      {content.summary ? (
        <Section>
          {content.summary.map((line) => (
            <Text
              key={line.label}
              style={{ ...paragraphStyle, margin: "0 0 4px" }}
            >
              <strong>{line.label}:</strong> {line.value}
            </Text>
          ))}
        </Section>
      ) : null}
      {content.paragraphs.map((paragraph) => (
        <Text key={paragraph} style={paragraphStyle}>
          {paragraph}
        </Text>
      ))}
      <ActionButton link={content.action} />
      {billingEmailFooter(supportEmail).map((line) => (
        <Text
          key={line}
          style={{ ...smallStyle, color: emailColors.mutedForeground }}
        >
          {line}
        </Text>
      ))}
    </NoticeEmailShell>
  );
}

/** Renders one e-mail: the same notice always renders the same message (a retry repeats it under the same key). */
export async function renderBillingNoticeEmail(
  email: BillingNoticeEmail,
  supportEmail: string
): Promise<{ html: string; subject: string; text: string }> {
  const content = billingNoticeContent(email);
  const element = (
    <BillingNoticeLayout content={content} supportEmail={supportEmail} />
  );
  const [html, text] = await Promise.all([
    render(element),
    render(element, { plainText: true }),
  ]);
  return { html, subject: content.subject, text };
}

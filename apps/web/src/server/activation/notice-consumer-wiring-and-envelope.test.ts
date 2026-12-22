import type { ActivationNoticeRecipientClient } from "@polaris/db/activation-notice-recipient";
import type {
  ActivationNoticeReread,
  ActivationNoticeStore,
} from "@polaris/db/activation-notice-store";
import { outboxIdempotencyKey } from "@polaris/domain/events/outbox";
import type { QueueEnvelope } from "@polaris/domain/events/queue-envelope";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ClosureNoticeSender } from "../privacy/closure-notice-email";
import { PermanentHandlerError } from "../queue/consumer";
import {
  type ActivationNoticeDependencies,
  activationNoticeDependenciesOf,
  activationNoticeEmailConfig,
  handleActivationNotice,
} from "./notice-consumer";

const NOTICE = "0199f0aa-2b3c-7d4e-8f90-123456789abc";
const ORG = "org_1";
const NOW = new Date("2026-11-12T17:00:00.000Z");
const AFTER_HOURS = new Date("2026-11-12T23:05:00.000Z");

type EmailBindingsInput = Parameters<typeof activationNoticeEmailConfig>[0];
type WiringBindings = Parameters<typeof activationNoticeDependenciesOf>[0];

const SECRETS = {
  ACTIVATION_SUPPRESSION_HMAC_SECRET: "suppression-secret-0123456789-abcdefgh",
  BETTER_AUTH_SECRET: "better-auth-secret-0123456789-abcdefghij",
  BILLING_PAYER_KEY: "billing-payer-key-0123456789-abcdefghijkl",
  OFFLINE_LEASE_SECRET: "offline-lease-secret-0123456789-abcdefghi",
  RESEND_WEBHOOK_SECRET: `whsec_${btoa("webhook-signing-key-0123456789-abc")}`,
  SYNC_PAYLOAD_HASH_SECRET: "sync-payload-secret-0123456789-abcdefghi",
  UNSUBSCRIBE_TOKEN_SECRET: "unsubscribe-secret-0123456789-abcdefghij",
};

function bindingsWith(
  overrides: Record<string, string | undefined> = {}
): EmailBindingsInput {
  const merged: Record<string, string | undefined> = {
    ACTIVATION_EMAIL_FROM: "Polaris <dicas@example.invalid>",
    BETTER_AUTH_BASE_URL: "https://app.example",
    BILLING_SUPPORT_EMAIL: "suporte@araute.app",
    RESEND_API_KEY: "re_test_key_not_real",
    ...SECRETS,
    ...overrides,
  };
  return Object.fromEntries(
    Object.entries(merged).filter(([, value]) => value !== undefined)
  ) as EmailBindingsInput;
}

function envelopeFor(noticeId: string): QueueEnvelope {
  return {
    attempt: 1,
    correlationId: "corr_1",
    event: { noticeId },
    eventId: "0199f0aa-0000-7000-8000-000000000001",
    idempotencyKey: outboxIdempotencyKey("activation.notice", noticeId),
    organizationId: ORG,
    type: "activation.notice",
    version: 1,
  };
}

function storeThatOwesA2(
  firstAttemptedAt: Date | null
): ActivationNoticeDependencies["notices"] {
  const reread: ActivationNoticeReread = {
    hasProduct: true,
    step: "a2",
    store: "Loja da Ana",
  };
  return {
    claim: vi.fn(() => Promise.resolve({ firstAttemptedAt, userId: "user_1" })),
    isSuppressed: vi.fn(() => Promise.resolve(false)),
    markAttempted: vi.fn(() => Promise.resolve(true)),
    markFailed: vi.fn(() => Promise.resolve(true)),
    markSent: vi.fn(() => Promise.resolve(true)),
    markSkipped: vi.fn(() => Promise.resolve(true)),
    stillOwed: vi.fn(() => Promise.resolve(reread)),
  } satisfies Pick<
    ActivationNoticeStore,
    | "claim"
    | "isSuppressed"
    | "markAttempted"
    | "markFailed"
    | "markSent"
    | "markSkipped"
    | "stillOwed"
  >;
}

function wiringBindings(
  overrides: Record<string, unknown> = {}
): WiringBindings {
  return {
    ...bindingsWith(),
    ACTIVATION_EMAILS_ENABLED: "true",
    AUTH_HYPERDRIVE: { connectionString: "postgresql://auth.invalid/db" },
    ...overrides,
  } as unknown as WiringBindings;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the id of the notice in the event", () => {
  it.each([
    { label: "a prefix before the UUID", noticeId: `x${NOTICE}` },
    { label: "a suffix after the UUID", noticeId: `${NOTICE}x` },
  ])(
    "refuses for good an id with $label, though the outbox key names it",
    async ({ noticeId }) => {
      const notices = storeThatOwesA2(null);
      const send = vi.fn<ClosureNoticeSender>();
      const dependencies: ActivationNoticeDependencies = {
        email: null,
        notices,
        now: () => NOW,
        recipients: { recipient: vi.fn(() => Promise.resolve(null)) },
        send,
        switchedOn: true,
      };

      const failure = await handleActivationNotice(
        dependencies,
        envelopeFor(noticeId)
      ).catch((error: unknown) => error);

      expect(failure).toBeInstanceOf(PermanentHandlerError);
      expect((failure as Error).message).toBe(
        "activation_notice_event_invalid"
      );
      expect(notices.claim).not.toHaveBeenCalled();
    }
  );
});

describe("the configuration of the tips", () => {
  it("trims the provider's key, so a secret pasted with a line break still authenticates", () => {
    const config = activationNoticeEmailConfig(
      bindingsWith({ RESEND_API_KEY: "  re_test_key_not_real\n" }),
      true
    );

    expect(config?.apiKey).toBe("re_test_key_not_real");
  });
});

describe("the wiring of the consumer in the Worker", () => {
  it("opens no authentication connection and leaves the e-mail off when the binding has no connection string", () => {
    const openRecipients =
      vi.fn<(connectionString: string) => ActivationNoticeRecipientClient>();

    const wired = activationNoticeDependenciesOf(
      wiringBindings({ AUTH_HYPERDRIVE: undefined }),
      storeThatOwesA2(null),
      openRecipients
    );

    expect(activationNoticeEmailConfig(wiringBindings(), true)).not.toBeNull();
    expect(openRecipients).not.toHaveBeenCalled();
    expect(wired.dependencies.switchedOn).toBe(true);
    expect(wired.dependencies.email).toBeNull();
  });

  it("opens the connection with the string of the binding and closes it when the consumer is done", async () => {
    const close = vi.fn(() => Promise.resolve());
    const client = {
      close,
      recipient: vi.fn(() => Promise.resolve(null)),
    } as unknown as ActivationNoticeRecipientClient;
    const openRecipients = vi.fn(
      (_connectionString: string): ActivationNoticeRecipientClient => client
    );

    const wired = activationNoticeDependenciesOf(
      wiringBindings(),
      storeThatOwesA2(null),
      openRecipients
    );

    expect(openRecipients).toHaveBeenCalledExactlyOnceWith(
      "postgresql://auth.invalid/db"
    );
    expect(wired.dependencies.email).not.toBeNull();
    expect(wired.dependencies.recipients).toBe(client);
    expect(close).not.toHaveBeenCalled();

    await wired.close();

    expect(close).toHaveBeenCalledTimes(1);
  });
});

describe("the warning of a late retry", () => {
  function spyWarn() {
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    return vi.spyOn(console, "warn").mockImplementation(() => undefined);
  }

  async function skipOutsideHours(firstAttemptedAt: Date | null) {
    const notices = storeThatOwesA2(firstAttemptedAt);
    const dependencies: ActivationNoticeDependencies = {
      email: activationNoticeEmailConfig(bindingsWith(), true),
      notices,
      now: () => AFTER_HOURS,
      recipients: {
        recipient: vi.fn(() => Promise.resolve("ana@exemplo.com")),
      },
      send: vi.fn<ClosureNoticeSender>(),
      switchedOn: true,
    };
    const outcome = await handleActivationNotice(
      dependencies,
      envelopeFor(NOTICE)
    );
    expect(outcome).toBe("skipped");
    expect(notices.markSkipped).toHaveBeenCalledWith(
      NOTICE,
      ORG,
      "outside_send_hours"
    );
  }

  it("raises no warning for a notice that never had an attempt: being after 20:00 is routine, not a failure of the provider", async () => {
    const warn = spyWarn();

    await skipOutsideHours(null);

    expect(JSON.stringify(warn.mock.calls)).not.toContain(
      "activation_notice_retry_outside_send_hours"
    );
  });

  it("raises the warning for a notice that was already tried", async () => {
    const warn = spyWarn();

    await skipOutsideHours(new Date("2026-11-12T22:50:00.000Z"));

    expect(JSON.stringify(warn.mock.calls)).toContain(
      "activation_notice_retry_outside_send_hours"
    );
  });
});

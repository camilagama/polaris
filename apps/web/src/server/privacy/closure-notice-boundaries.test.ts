import type { ClosureNoticeRecipient } from "@polaris/db/closure-notice-recipient";
import { outboxIdempotencyKey } from "@polaris/domain/events/outbox";
import type { QueueEnvelope } from "@polaris/domain/events/queue-envelope";
import { describe, expect, it, vi } from "vitest";
import { PermanentHandlerError } from "../queue/consumer";
import {
  closureNoticeEmailConfig,
  handleClosureNotice,
  handOverOwedClosureNotices,
} from "./closure-notice";

const NOTICE = "0199f0aa-2b3c-7d4e-8f90-123456789abc";

function envelopeFor(noticeId: string): QueueEnvelope {
  return {
    attempt: 1,
    correlationId: "corr_1",
    event: { noticeId },
    eventId: "0199f0aa-0000-7000-8000-000000000001",
    idempotencyKey: outboxIdempotencyKey(
      "organization.closure_notice",
      noticeId
    ),
    organizationId: "org_closure_notice",
    type: "organization.closure_notice",
    version: 1,
  };
}

function dependencies() {
  const recipient: ClosureNoticeRecipient = {
    email: "dono@example.invalid",
    verified: true,
  };
  const notices = {
    claimClosureNoticeDelivery: vi.fn((_notice: string, _org: string) =>
      Promise.resolve(null)
    ),
    listOwedClosureNotices: vi.fn(
      (_limit: number) =>
        Promise.resolve([]) as Promise<
          { noticeId: string; organizationId: string }[]
        >
    ),
    markClosureNoticeFailed: vi.fn(
      (_notice: string, _org: string, _code: string) => Promise.resolve(true)
    ),
    markClosureNoticeSent: vi.fn((_notice: string, _org: string) =>
      Promise.resolve(true)
    ),
  };
  return {
    dependencies: {
      email: {
        config: {
          apiKey: "re_test_key_not_real",
          appOrigin: "https://app.example.invalid",
          from: "Polaris <avisos@example.invalid>",
        },
        recipients: {
          recipient: vi.fn((_notice: string, _org: string) =>
            Promise.resolve(recipient)
          ),
        },
        send: vi.fn(),
      },
      notices,
    },
    notices,
  };
}

describe("the notice ID an event may name", () => {
  it("refuses an ID with anything before or after the UUID, even when the outbox key names the same text", async () => {
    const { dependencies: deps, notices } = dependencies();
    for (const noticeId of [`x${NOTICE}`, `${NOTICE}x`, `${NOTICE}\n`]) {
      // biome-ignore lint/performance/noAwaitInLoops: one refusal at a time, for a clear failure
      await expect(
        handleClosureNotice(deps, envelopeFor(noticeId))
      ).rejects.toBeInstanceOf(PermanentHandlerError);
    }
    expect(notices.claimClosureNoticeDelivery).not.toHaveBeenCalled();
  });

  it("takes the plain UUID to the database", async () => {
    const { dependencies: deps, notices } = dependencies();
    await expect(handleClosureNotice(deps, envelopeFor(NOTICE))).resolves.toBe(
      "not_due"
    );
    expect(notices.claimClosureNoticeDelivery).toHaveBeenCalledWith(
      NOTICE,
      "org_closure_notice"
    );
  });
});

describe("the size of the handover of the owed closure notices", () => {
  it("asks for 20 owed notices in a run when nobody gives a limit", async () => {
    const { dependencies: deps, notices } = dependencies();
    await handOverOwedClosureNotices(deps);
    expect(notices.listOwedClosureNotices).toHaveBeenCalledTimes(1);
    expect(notices.listOwedClosureNotices).toHaveBeenCalledWith(20);
  });
});

describe("the pieces of the configuration of the e-mail of the notices", () => {
  const on = {
    AUTH_EMAIL_FROM: "Polaris <avisos@example.invalid>",
    BETTER_AUTH_BASE_URL: "https://app.example.invalid",
    CLOSURE_NOTICE_EMAIL_ENABLED: "true",
    RESEND_API_KEY: "re_test_key_not_real",
  };

  it("stays off when the sender is only blanks, and trims the one it keeps", () => {
    expect(
      closureNoticeEmailConfig({ ...on, AUTH_EMAIL_FROM: "   " })
    ).toBeNull();
    expect(
      closureNoticeEmailConfig({
        ...on,
        AUTH_EMAIL_FROM: "  Polaris <avisos@example.invalid>  ",
      })?.from
    ).toBe("Polaris <avisos@example.invalid>");
  });

  it("leaves the reply-to out when there is none or it is only blanks", () => {
    const expected = {
      apiKey: "re_test_key_not_real",
      appOrigin: "https://app.example.invalid",
      from: "Polaris <avisos@example.invalid>",
    };
    expect(closureNoticeEmailConfig(on)).toStrictEqual(expected);
    expect(
      closureNoticeEmailConfig({ ...on, AUTH_EMAIL_REPLY_TO: "   " })
    ).toStrictEqual(expected);
    expect(
      closureNoticeEmailConfig({
        ...on,
        AUTH_EMAIL_REPLY_TO: "ajuda@example.invalid",
      })
    ).toStrictEqual({ ...expected, replyTo: "ajuda@example.invalid" });
  });
});

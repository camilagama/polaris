import { describe, expect, it } from "vitest";
import {
  classifyDeadLetter,
  DEAD_LETTER_CAUSES,
  DEAD_LETTER_NOTICE_KIND,
  deadLetterNotice,
} from "./dead-letter";

const EVENT = "0199a1b2-c3d4-7e5f-9a6b-7c8d9e0f1a2c";

const notice = {
  cause: "wrong_queue",
  eventId: EVENT,
  kind: DEAD_LETTER_NOTICE_KIND,
  messageId: "msg-1",
  organizationId: "org_1",
  type: "data_export.requested",
  version: 1,
};

describe("the causes", () => {
  it("are the four the incident table allows, retries exhausted first", () => {
    expect(DEAD_LETTER_CAUSES).toEqual([
      "retries_exhausted",
      "invalid_envelope",
      "unknown_type",
      "wrong_queue",
    ]);
  });
});

describe("the event ID of a notice", () => {
  it("is named only when the whole text is a UUID", () => {
    expect(
      deadLetterNotice({
        cause: "wrong_queue",
        eventId: `${EVENT}x`,
        messageId: "msg-1",
        organizationId: "org_1",
        type: "data_export.requested",
      })
    ).not.toHaveProperty("eventId");
  });

  it("is refused by the classifier when text follows the UUID", () => {
    expect(
      classifyDeadLetter({ ...notice, eventId: `${EVENT}-extra` }, "dlq-1")
    ).toEqual({
      cause: "invalid_envelope",
      event: null,
      reference: "dlq-1",
      subject: "unknown",
    });
  });
});

describe("the reference of a message", () => {
  it("is kept at 128 characters and dropped at 129", () => {
    const longest = "a".repeat(128);
    expect(
      deadLetterNotice({ cause: "invalid_envelope", messageId: longest })
    ).toHaveProperty("messageId", longest);
    expect(
      deadLetterNotice({
        cause: "invalid_envelope",
        messageId: `${longest}a`,
      })
    ).not.toHaveProperty("messageId");
    expect(classifyDeadLetter({ kind: "other" }, longest).reference).toBe(
      longest
    );
    expect(classifyDeadLetter({ kind: "other" }, `${longest}a`).reference).toBe(
      null
    );
  });

  it("is dropped when the notice carries it as a number, even one that reads like a token", () => {
    expect(
      classifyDeadLetter({ ...notice, messageId: 12_345 }, "dlq-1").reference
    ).toBe(EVENT);
    expect(
      classifyDeadLetter(
        {
          cause: "invalid_envelope",
          kind: DEAD_LETTER_NOTICE_KIND,
          messageId: 12_345,
          version: 1,
        },
        "dlq-1"
      ).reference
    ).toBe("dlq-1");
  });
});

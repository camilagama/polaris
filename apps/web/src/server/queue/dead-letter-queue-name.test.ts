import { describe, expect, it } from "vitest";
import { isDeadLetterQueue } from "./dead-letter";

describe("the environment suffix of the dead-letter queue name", () => {
  it("may hold several hyphen-separated parts", () => {
    expect(isDeadLetterQueue("polaris-dlq-staging-eu")).toBe(true);
  });

  it("may hold digits", () => {
    expect(isDeadLetterQueue("polaris-dlq-staging2")).toBe(true);
    expect(isDeadLetterQueue("polaris-dlq-2")).toBe(true);
  });

  it("is lowercase: a queue name with an uppercase suffix is another queue", () => {
    expect(isDeadLetterQueue("polaris-dlq-Staging")).toBe(false);
    expect(isDeadLetterQueue("polaris-dlq-stagiNg")).toBe(false);
  });
});

import { describe, expect, it } from "vitest";
import { redact, redactText } from "./redaction";

/** Every value here is made up. */
describe("a secret or a phone number in a free text", () => {
  it("masks the temporary access key of AWS", () => {
    expect(redactText("chave ASIAIOSFODNN7EXAMPLE fim")).toBe(
      "chave [REDACTED:secret] fim"
    );
  });

  it("masks a webhook secret", () => {
    expect(redactText("assinado com whsec_teste00000000 agora")).toBe(
      "assinado com [REDACTED:secret] agora"
    );
  });

  it("masks a landline written without separators", () => {
    expect(redactText("ligar 1133334444 hoje")).toBe(
      "ligar [REDACTED:phone] hoje"
    );
  });
});

describe("what `redact` writes for an object that is not plain data", () => {
  it("writes null for an invalid date and keeps the rest of the event", () => {
    expect(redact({ date: new Date("sem data"), lines: 2 })).toEqual({
      date: null,
      lines: 2,
    });
  });

  it("names a request and a response instead of reading them", () => {
    expect(
      redact({
        request: new Request("https://loja.test/"),
        response: new Response("corpo"),
      })
    ).toEqual({ request: "[Request]", response: "[Response]" });
  });

  it("writes the size of a buffer", () => {
    expect(redact({ buffer: new ArrayBuffer(8) })).toEqual({
      buffer: "[BINARY:8]",
    });
  });

  it("keeps 100 of the extra fields of an error", () => {
    const extras = Object.fromEntries(
      Array.from({ length: 150 }, (_, index) => [`campo${index}`, index])
    );

    const { error } = redact({
      error: Object.assign(new Error("falhou"), extras),
    }) as { error: Record<string, unknown> };

    expect(
      Object.keys(error).filter((key) => key.startsWith("campo"))
    ).toHaveLength(100);
  });
});

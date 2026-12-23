import { describe, expect, it } from "vitest";
import { sanitizeEvent, sanitizeUrl } from "./sentry-sanitize";

/** Made-up data. The free text and the key names around it match no redaction pattern on purpose. */
const TYPED = "entregar na portaria dos fundos";
const EMAIL = "maria.silva@example.com.br";

describe("free text typed in a form", () => {
  it.each(["fields", "form", "form_data", "Form-Values", "inputs", "payload"])(
    "never leaves under the key %s, also inside a list",
    (key) => {
      const sent = sanitizeEvent({
        extra: { itens: [{ [key]: { observacao: TYPED } }] },
        type: undefined,
      });

      expect(JSON.stringify(sent)).not.toContain(TYPED);
    }
  );
});

describe("a query name that carries personal data", () => {
  it("is masked when it has no value", () => {
    expect(sanitizeUrl(`/busca?${EMAIL}`)).toBe("/busca?[REDACTED:email]");
  });

  it("is masked when it has a value", () => {
    expect(sanitizeUrl(`/busca?${EMAIL}=1`)).toBe(
      "/busca?[REDACTED:email]=[REDACTED]"
    );
  });
});

describe("the parts of an event that can carry data", () => {
  it("masks the query of a stack frame file name", () => {
    const sent = sanitizeEvent({
      exception: {
        values: [
          {
            stacktrace: {
              frames: [{ filename: "/assets/index-A1.js?token=abc123" }],
            },
          },
        ],
      },
      type: undefined,
    });

    expect(sent.exception?.values?.[0]?.stacktrace?.frames).toEqual([
      { filename: "/assets/index-A1.js?token=[REDACTED]" },
    ]);
  });

  it("drops the host name and the log parameters, and masks the log message", () => {
    const sent = sanitizeEvent({
      logentry: { message: `cliente ${EMAIL}`, params: [TYPED] },
      server_name: "notebook-da-maria",
      type: undefined,
    });

    expect(sent).toEqual({
      logentry: { message: "cliente [REDACTED:email]" },
    });
  });
});

describe("the mechanism of an exception", () => {
  const sentData = (data: Record<string, string>) =>
    sanitizeEvent({
      exception: {
        values: [{ mechanism: { data, type: "instrument" } }],
      },
      type: undefined,
    }).exception?.values?.[0]?.mechanism?.data;

  it("keeps the names of the handler and of the target", () => {
    const names = {
      function: "addEventListener",
      handler: "onClick",
      target: "EventTarget",
      type: "click",
    };

    expect(sentData(names)).toEqual(names);
  });

  it("masks personal data inside a kept name", () => {
    expect(sentData({ handler: `salvar ${EMAIL}` })).toEqual({
      handler: "salvar [REDACTED:email]",
    });
  });
});

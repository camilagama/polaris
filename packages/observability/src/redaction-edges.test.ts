import { describe, expect, it } from "vitest";
import { redact, redactText } from "./redaction";

/**
 * The edges of what `redactText` masks and what it leaves alone in a free text: where an IPv4 address ends, what is
 * not an IPv6 address, where an e-mail address begins and ends, how long a text is read, and how mixed a long word
 * has to be to count as a token; and what `redact` keeps of an event: how many entries of a list, how deep it goes
 * into lists and errors, the stack of an error, boxed values and addresses. Every text is written by hand and is fictitious.
 */
describe("an IPv4 address", () => {
  it("is masked at the highest value of every number", () => {
    expect(redactText("de 255.255.255.255 agora")).toBe(
      "de [REDACTED:ip] agora"
    );
  });

  it("is left alone when one of its numbers is above 255", () => {
    expect(redactText("versão 1.2.3.999 do app")).toBe(
      "versão 1.2.3.999 do app"
    );
  });
});

describe("what looks like an IPv6 address but is not", () => {
  it("a text with two `::` is left alone", () => {
    expect(redactText("trecho 1::2::3 fim")).toBe("trecho 1::2::3 fim");
  });

  it("a text of eight groups with the last one empty is left alone", () => {
    expect(redactText("trecho 1:2:3:4:5:6:7: fim")).toBe(
      "trecho 1:2:3:4:5:6:7: fim"
    );
  });
});

describe("an e-mail address in a text", () => {
  it("does not take the end of the address before it as its own beginning", () => {
    expect(redactText("a@b.cc@d.ee")).toBe("[REDACTED:email]@d.ee");
  });

  it("leaves the full stop that ends the sentence out of it", () => {
    expect(redactText("escreva para ana@loja.com. Obrigado")).toBe(
      "escreva para [REDACTED:email]. Obrigado"
    );
  });

  it("is not one without something before the @", () => {
    expect(redactText("o domínio @loja.com serve")).toBe(
      "o domínio @loja.com serve"
    );
  });

  it("is not one when the host has no dot", () => {
    expect(redactText("ana@localhost")).toBe("ana@localhost");
  });

  it("is not one when the host starts with a dot", () => {
    expect(redactText("ana@.loja")).toBe("ana@.loja");
  });
});

describe("how much of a text is read", () => {
  const word = "palavra ";

  it("keeps a text of exactly 4096 characters whole", () => {
    const text = word.repeat(512);

    expect(text).toHaveLength(4096);
    expect(redactText(text)).toBe(text);
  });
});

describe("a long word that changes between lower case, upper case and digits", () => {
  it("is a token when 45% of its characters change class", () => {
    const word = "adFI03psUX58ehJM036twzYB58ilNQ03xaCF58mp";

    expect(word).toHaveLength(40);
    expect(redactText(`chave ${word} fim`)).toBe("chave [REDACTED:secret] fim");
  });
});

/** `[[[x]]]`: `levels` arrays, one inside the other. */
function nested(levels: number): unknown {
  let value: unknown = "x";
  for (let level = 0; level < levels; level += 1) {
    value = [value];
  }
  return value;
}

/** How many errors deep the chain goes before the policy cuts it, following `next` in each. */
function chainLength(
  value: unknown,
  next: (error: Record<string, unknown>) => unknown
): number {
  let length = 0;
  let current = value;
  while (typeof current === "object" && current !== null) {
    length += 1;
    current = next(current as Record<string, unknown>);
  }
  return length;
}

describe("what `redact` keeps of a list", () => {
  it("keeps a list of exactly 100 entries whole", () => {
    const { list } = redact({
      list: Array.from({ length: 100 }, (_, index) => index),
    }) as { list: unknown[] };

    expect(list).toHaveLength(100);
    expect(list.at(-1)).toBe(99);
  });

  it("goes eight lists deep and cuts the ninth", () => {
    const { list } = redact({ list: nested(9) });

    expect(JSON.stringify(list)).toBe('[[[[[[[["[TRUNCATED]"]]]]]]]]');
  });
});

describe("what `redact` keeps of an error", () => {
  it("keeps the stack as a masked text", () => {
    const error = new Error("falhou");
    error.stack = "Error: falhou\n    at ana@loja.com";

    const { error: kept } = redact({ error }) as {
      error: Record<string, unknown>;
    };

    expect(kept.stack).toBe("Error: falhou\n    at [REDACTED:email]");
  });

  it("has no stack to keep when the error has none", () => {
    const error = new Error("falhou");
    error.stack = undefined as unknown as string;

    const { error: kept } = redact({ error }) as {
      error: Record<string, unknown>;
    };

    expect("stack" in kept).toBe(false);
  });

  it("follows the cause eight errors deep and cuts the ninth", () => {
    let error = new Error("fim");
    for (let index = 0; index < 9; index += 1) {
      error = new Error(`nível ${index}`, { cause: error });
    }

    const { error: kept } = redact({ error }) as { error: unknown };

    expect(chainLength(kept, (value) => value.cause)).toBe(8);
  });

  it("follows the errors of an aggregate four deep, each costing the list and the error, and cuts the fifth", () => {
    let error = new AggregateError([], "fim");
    for (let index = 0; index < 9; index += 1) {
      error = new AggregateError([error], `nível ${index}`);
    }

    const { error: kept } = redact({ error }) as { error: unknown };

    expect(
      chainLength(kept, (value) => (value.errors as unknown[] | undefined)?.[0])
    ).toBe(4);
  });

  it("follows the extra fields of an error eight deep and cuts the ninth", () => {
    let error = Object.assign(new Error("fim"), { next: null as unknown });
    for (let index = 0; index < 9; index += 1) {
      error = Object.assign(new Error(`nível ${index}`), { next: error });
    }

    const { error: kept } = redact({ error }) as { error: unknown };

    expect(chainLength(kept, (value) => value.next)).toBe(8);
  });
});

describe("what `redact` keeps of a boxed value and of an address", () => {
  it("reads a boxed text, number and boolean as the value inside", () => {
    expect(
      redact({
        flag: new Object(false),
        number: new Object(7),
        text: new Object("ola"),
      })
    ).toEqual({ flag: false, number: 7, text: "ola" });
  });

  it("masks the secret inside the address of a link", () => {
    const { link } = redact({
      link: new URL("https://loja.test/?token=abc12345secret"),
    }) as { link: string };

    expect(link).toBe("https://loja.test/?[REDACTED:secret]");
  });
});

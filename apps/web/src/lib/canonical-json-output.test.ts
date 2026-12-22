import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { type CanonicalJson, canonicalJson, sha256Hex } from "./canonical-json";

function parsed(text: string): CanonicalJson {
  return JSON.parse(text) as CanonicalJson;
}

describe("canonicalJson output", () => {
  it("sorts the keys of an object, with no spaces", () => {
    expect(canonicalJson(parsed('{"b":1,"a":2,"c":3}'))).toBe(
      '{"a":2,"b":1,"c":3}'
    );
  });

  it("gives the same text to objects that differ only in key order, at every depth", () => {
    const first = canonicalJson(
      parsed('{"b":null,"a":{"y":[{"q":1,"p":2}],"x":1}}')
    );
    const second = canonicalJson(
      parsed('{"a":{"x":1,"y":[{"p":2,"q":1}]},"b":null}')
    );
    expect(first).toBe(second);
    expect(first).toBe('{"a":{"x":1,"y":[{"p":2,"q":1}]},"b":null}');
  });

  it("writes an array in brackets, in its own order, separated by commas only", () => {
    expect(canonicalJson([3, "a", null, true, [1, 2]])).toBe(
      '[3,"a",null,true,[1,2]]'
    );
  });

  it("writes the empty object and the empty array", () => {
    expect(canonicalJson({})).toBe("{}");
    expect(canonicalJson([])).toBe("[]");
    expect(canonicalJson(parsed('{"b":[],"a":{}}'))).toBe('{"a":{},"b":[]}');
  });

  it("quotes and escapes the keys", () => {
    expect(canonicalJson(parsed('{"c d":2,"a\\"b":1}'))).toBe(
      '{"a\\"b":1,"c d":2}'
    );
  });

  it("writes scalars as JSON", () => {
    expect(canonicalJson("a\nb")).toBe('"a\\nb"');
    expect(canonicalJson(1.5)).toBe("1.5");
    expect(canonicalJson(false)).toBe("false");
    expect(canonicalJson(null)).toBe("null");
  });
});

describe("sha256Hex output", () => {
  it("is SHA-256 in lowercase hex (the standard vector of 'abc')", async () => {
    expect(await sha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
    );
  });

  it("hashes the text as it is, without trimming the edges", async () => {
    const text = "  abc\n";
    const expected = createHash("sha256").update(text).digest("hex");
    expect(await sha256Hex(text)).toBe(expected);
    expect(await sha256Hex(text)).not.toBe(await sha256Hex("abc"));
  });

  it("hashes the UTF-8 bytes of accented text", async () => {
    const text = "ação";
    expect(await sha256Hex(text)).toBe(
      createHash("sha256").update(text, "utf8").digest("hex")
    );
  });
});

import { describe, expect, it } from "vitest";
import {
  AUTH_ENTRY_PATHS,
  renderStaticHeadersFile,
  securityHeaders,
} from "./index";

const NONCE = "dGVzdC1ub25jZS0xMjM0NQ==";
const STYLE_HASH = "sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=";
const EXACT_ORIGIN = /exact https origin/;
const NONCE_REQUIRED = /needs the nonce/;
const ONLY_STYLE_HASHES = /only the sha256 hashes/;

// Each value is written into the policy as it is: whatever passes the check becomes part of the header.
describe("a value that is not exactly what it claims to be", () => {
  it.each([
    "* https://a.example.com",
    "'unsafe-inline' https://a.example.com",
    "https://a.example.com:123456",
  ])("is refused as a source: %s", (source) => {
    expect(() =>
      securityHeaders("app-shell", { connectSources: [source] })
    ).toThrow(EXACT_ORIGIN);
  });

  it.each([
    `${NONCE}' 'unsafe-inline`,
    // one character short of 128 bits in base64
    "a".repeat(21),
  ])("is refused as a nonce: %s", (nonce) => {
    expect(() => securityHeaders("public-document", { nonce })).toThrow(
      NONCE_REQUIRED
    );
  });

  it("is refused as a style hash when something comes before the hash", () => {
    expect(() =>
      securityHeaders("form-document", {
        styleHashes: [`x' 'unsafe-inline' '${STYLE_HASH}`],
      })
    ).toThrow(ONLY_STYLE_HASHES);
  });
});

describe("the whole policy of a public document", () => {
  it("opens its own scripts, styles, images, fonts and connections, and no manifest or plugin", () => {
    expect(
      securityHeaders("public-document", { nonce: NONCE })[
        "Content-Security-Policy"
      ]
    ).toBe(
      [
        "default-src 'none'",
        `script-src 'self' 'nonce-${NONCE}'`,
        "style-src 'self'",
        "img-src 'self'",
        "font-src 'self'",
        "connect-src 'self'",
        "manifest-src 'none'",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        "frame-ancestors 'none'",
      ].join("; ")
    );
  });
});

describe("the static headers file with an extra origin", () => {
  it("opens it on the sign-in pages too, whose policy replaces the one of /*", () => {
    const options = { connectSources: ["https://o1.ingest.example.com"] };
    const file = renderStaticHeadersFile(options);
    const entryPolicy = securityHeaders("auth-entry", options)[
      "Content-Security-Policy"
    ];

    expect(entryPolicy).toContain("https://o1.ingest.example.com");
    for (const path of AUTH_ENTRY_PATHS.flatMap((page) => [page, `${page}/`])) {
      expect(file).toContain(
        `\n${path}\n  ! Content-Security-Policy\n  Content-Security-Policy: ${entryPolicy}\n`
      );
    }
  });
});

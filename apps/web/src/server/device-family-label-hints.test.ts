import { describe, expect, it } from "vitest";
import { DEVICE_FAMILY_LABELS, deviceFamilyLabel } from "./device-family-label";

const headers = (values: Record<string, string>) => new Headers(values);

const SAFARI_IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";

describe("an empty Sec-CH-UA", () => {
  it("is no hint: the browser comes from the User-Agent", () => {
    expect(
      deviceFamilyLabel(
        headers({ "sec-ch-ua": "", "user-agent": SAFARI_IPHONE })
      )
    ).toBe("Safari no iPhone");
  });
});

describe("a Sec-CH-UA-Platform that names a property of every object", () => {
  it.each([
    "constructor",
    "toString",
    "__proto__",
    "hasOwnProperty",
    "valueOf",
  ])("takes %s for no system and falls back to the User-Agent", (name) => {
    const label = deviceFamilyLabel(
      headers({
        "sec-ch-ua": '"Google Chrome";v="126"',
        "sec-ch-ua-platform": `"${name}"`,
        "user-agent": "Mozilla/5.0 (Linux; Android 14) Chrome/126.0.0.0",
      })
    );
    expect(label).toBe("Chrome no Android");
  });

  it("gives a name of the table when the User-Agent knows no system either", () => {
    const label = deviceFamilyLabel(
      headers({
        "sec-ch-ua": '"Google Chrome";v="126"',
        "sec-ch-ua-platform": '"constructor"',
      })
    );
    expect(label).toBe("Chrome");
    expect(DEVICE_FAMILY_LABELS.has(label ?? "")).toBe(true);
  });
});

describe("the first 512 characters of a header", () => {
  const FIREFOX = "Firefox";

  it("see a token that ends exactly at the 512th character", () => {
    const userAgent = `${"x".repeat(512 - FIREFOX.length)}${FIREFOX}`;
    expect(userAgent).toHaveLength(512);
    expect(deviceFamilyLabel(headers({ "user-agent": userAgent }))).toBe(
      "Firefox"
    );
  });

  it("do not see a token that ends at the 513th", () => {
    const userAgent = `${"x".repeat(513 - FIREFOX.length)}${FIREFOX}`;
    expect(userAgent).toHaveLength(513);
    expect(deviceFamilyLabel(headers({ "user-agent": userAgent }))).toBeNull();
  });
});

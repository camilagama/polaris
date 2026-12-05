import { describe, expect, it } from "vitest";
import { deviceFamilyLabel } from "./device-family-label";

const headers = (values: Record<string, string>) => new Headers(values);

describe("the Safari that only half says so, in the User-Agent", () => {
  it("is not Safari when the User-Agent has the Safari token but no Version/", () => {
    expect(
      deviceFamilyLabel(
        headers({
          "user-agent":
            "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15 (KHTML, like Gecko) Safari/605.1.15",
        })
      )
    ).toBe("Navegador no Linux");
  });

  it("is not Safari when the User-Agent has Version/ but no Safari token", () => {
    expect(
      deviceFamilyLabel(
        headers({
          "user-agent":
            "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5",
        })
      )
    ).toBe("Navegador no Linux");
  });

  it("is Safari when it has both", () => {
    expect(
      deviceFamilyLabel(
        headers({
          "user-agent":
            "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
        })
      )
    ).toBe("Safari no Linux");
  });
});

describe("a platform hint with only one quote is not a platform", () => {
  const firefox = "Mozilla/5.0 (rv:128.0) Gecko/20100101 Firefox/128.0";

  it.each([
    ['an opening quote only: "Androidx', '"Androidx'],
    ['a closing quote only: xAndroid"', 'xAndroid"'],
  ])("%s gives no system, so the User-Agent decides", (_, platform) => {
    expect(
      deviceFamilyLabel(
        headers({ "sec-ch-ua-platform": platform, "user-agent": firefox })
      )
    ).toBe("Firefox");
  });

  it("takes the quoted and the bare platform", () => {
    for (const platform of ['"Android"', "Android"]) {
      expect(
        deviceFamilyLabel(
          headers({ "sec-ch-ua-platform": platform, "user-agent": firefox })
        )
      ).toBe("Firefox no Android");
    }
  });
});

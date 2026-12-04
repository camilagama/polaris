import { describe, expect, it } from "vitest";
import { formatWhatsapp } from "./public-catalog-model";

describe("the WhatsApp number as the field shows it, at the edges", () => {
  it("writes a number whose area code is 55 (Rio Grande do Sul) without the country code", () => {
    expect(formatWhatsapp("55912345678")).toBe("(55) 91234-5678");
  });

  it("keeps as saved a number of 12 digits that does not start with the country code", () => {
    expect(formatWhatsapp("111234567890")).toBe("111234567890");
  });

  it("writes the country code when it was saved with the 11 digits", () => {
    expect(formatWhatsapp("5511912345678")).toBe("+55 (11) 91234-5678");
  });
});

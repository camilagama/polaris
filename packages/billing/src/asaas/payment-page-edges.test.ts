import { describe, expect, it } from "vitest";
import { asaasPaymentPageUrl } from "./payment-page";

describe("asaasPaymentPageUrl edges", () => {
  it("refuses an address with a password and no user", () => {
    expect(
      asaasPaymentPageUrl("https://:segredo@asaas.com/i/abc", {
        sandbox: false,
      })
    ).toBeNull();
  });

  it("passes on the normalized address, not the text it came in", () => {
    expect(
      asaasPaymentPageUrl("HTTPS://WWW.ASAAS.COM/i/Abc", { sandbox: false })
    ).toBe("https://www.asaas.com/i/Abc");
  });
});

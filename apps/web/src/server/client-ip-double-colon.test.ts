import { describe, expect, it } from "vitest";
import { clientIp } from "./client-ip";

const identityOf = (value: string) =>
  clientIp(
    new Request("https://app.example.test/", {
      headers: { "cf-connecting-ip": value },
    })
  );

describe("clientIp, double colon", () => {
  it("counts no address for text with two double colons, even when its groups add up to eight", () => {
    expect(identityOf("1:2:3:4::5:6:7:8::")).toBeUndefined();
  });

  it("still reads the address with one double colon whose groups are the same", () => {
    expect(identityOf("1:2:3:4::5:6:7")).toBe("1:2:3:4::/64");
  });
});

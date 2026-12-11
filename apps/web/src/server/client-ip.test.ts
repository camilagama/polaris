import { describe, expect, it } from "vitest";
import { clientIp } from "./client-ip";

const identityOf = (value: string | null) =>
  clientIp(
    new Request("https://app.example.test/", {
      headers: value === null ? {} : { "cf-connecting-ip": value },
    })
  );

describe("clientIp", () => {
  it("keeps an IPv4 address whole, in one spelling", () => {
    expect(identityOf("203.0.113.17")).toBe("203.0.113.17");
    expect(identityOf("203.000.113.017")).toBe("203.0.113.17");
  });

  it("reads a mapped IPv4 address as the IPv4 address", () => {
    expect(identityOf("::ffff:203.0.113.17")).toBe("203.0.113.17");
    expect(identityOf("::FFFF:cb00:7111")).toBe("203.0.113.17");
  });

  it("counts an IPv6 address by its /64", () => {
    const net = identityOf("2001:db8:1:2:aaaa:bbbb:cccc:dddd");
    expect(net).toBe("2001:db8:1:2::/64");
    expect(identityOf("2001:0DB8:0001:0002::1")).toBe(net);
    expect(identityOf("2001:db8:1:3::1")).not.toBe(net);
  });

  it("counts no address for a missing header or for text that is not an address", () => {
    for (const value of [
      null,
      "",
      "abc",
      "999.1.1.1",
      "1.2.3.4, 5.6.7.8",
      "2001:db8::1 2",
      `2001:db8::${"1".repeat(60)}`,
    ]) {
      expect(identityOf(value)).toBeUndefined();
    }
  });

  it("keeps an IPv4 address whose octets reach 255 and refuses one past it", () => {
    expect(identityOf("203.0.113.255")).toBe("203.0.113.255");
    expect(identityOf("255.255.255.255")).toBe("255.255.255.255");
    expect(identityOf("203.0.113.256")).toBeUndefined();
  });

  it("reads a mapped address by its last two groups, whatever their bytes", () => {
    expect(identityOf("::ffff:cb01:7111")).toBe("203.1.113.17");
    expect(identityOf("::ffff:ffff:ffff")).toBe("255.255.255.255");
  });

  it("counts an address that only starts like a mapped one by its /64", () => {
    // zero groups up to the one that is not: none of these is the mapped form, which needs five zero groups and ffff
    expect(identityOf("0:1:2:3:4:5:6:7")).toBe("0:1:2:3::/64");
    expect(identityOf("0:0:1:2:3:4:5:6")).toBe("0:0:1:2::/64");
    expect(identityOf("0:0:0:1:2:3:4:5")).toBe("0:0:0:1::/64");
    expect(identityOf("0:0:0:0:1:2:3:4")).toBe("0:0:0:0::/64");
    expect(identityOf("0:0:0:0:0:1:2:3")).toBe("0:0:0:0::/64");
  });

  it("counts an address with ffff in the sixth group by its /64 when an earlier group is not zero", () => {
    expect(identityOf("1:0:0:0:0:ffff:1:2")).toBe("1:0:0:0::/64");
    expect(identityOf("0:1:0:0:0:ffff:1:2")).toBe("0:1:0:0::/64");
    expect(identityOf("0:0:1:0:0:ffff:1:2")).toBe("0:0:1:0::/64");
    expect(identityOf("0:0:0:1:0:ffff:1:2")).toBe("0:0:0:1::/64");
    expect(identityOf("0:0:0:0:1:ffff:1:2")).toBe("0:0:0:0::/64");
  });

  it("takes a double colon for one group or more, and only one of them", () => {
    expect(identityOf("1:2:3:4:5:6:7::")).toBe("1:2:3:4::/64");
    expect(identityOf("1:2:3:4:5:6:7:8::")).toBeUndefined();
    expect(identityOf("1::2::3")).toBeUndefined();
  });

  it("reads an address of exactly 64 characters and refuses one more", () => {
    const sixtyFour = `fe80::1%${"z".repeat(56)}`;
    expect(sixtyFour).toHaveLength(64);
    expect(identityOf(sixtyFour)).toBe("fe80:0:0:0::/64");
    expect(identityOf(`${sixtyFour}z`)).toBeUndefined();
  });
});

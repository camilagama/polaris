import { describe, expect, it } from "vitest";
import {
  InvalidAccessLogRequestError,
  normalizeAccessLogRequest,
} from "./access-log";

const REFERENCE = "1234567-42.2026.8.26.0100";

function readOf(input: Parameters<typeof normalizeAccessLogRequest>[0]) {
  return normalizeAccessLogRequest({
    from: "2026-10-01T00:00:00.000Z",
    legalReference: REFERENCE,
    to: "2026-10-08T00:00:00.000Z",
    ...input,
  });
}

function refusalOf(input: Parameters<typeof normalizeAccessLogRequest>[0]) {
  try {
    readOf(input);
  } catch (error) {
    expect(error).toBeInstanceOf(InvalidAccessLogRequestError);
    return (error as InvalidAccessLogRequestError).code;
  }
  return null;
}

function ipFilterOf(ip: string) {
  return readOf({ ip }).filter;
}

describe("the length of an IP address", () => {
  const ipv6Of45 = "2001:0db8:0000:0000:0000:0000:192.000.002.255";
  const ipv6Of46 = `0${ipv6Of45}`;

  it("accepts 45 characters, the longest text of an IPv6 address", () => {
    expect(ipv6Of45).toHaveLength(45);
    expect(ipFilterOf(ipv6Of45)).toEqual({ ip: ipv6Of45, kind: "ip" });
  });

  it("refuses 46 characters", () => {
    expect(ipv6Of46).toHaveLength(46);
    expect(refusalOf({ ip: ipv6Of46 })).toBe("invalid_filter");
  });

  it("counts the address after the spaces around it are removed", () => {
    expect(ipFilterOf(`  ${ipv6Of45}  `)).toEqual({
      ip: ipv6Of45,
      kind: "ip",
    });
  });
});

describe("the octets of an IPv4 address", () => {
  it("accepts 255 in each of the four positions", () => {
    for (const ip of [
      "255.0.2.1",
      "192.255.2.1",
      "192.0.255.1",
      "192.0.2.255",
    ]) {
      expect(ipFilterOf(ip), ip).toEqual({ ip, kind: "ip" });
    }
  });

  it("refuses 256 in each of the four positions", () => {
    for (const ip of [
      "256.0.2.1",
      "192.256.2.1",
      "192.0.256.1",
      "192.0.2.256",
    ]) {
      expect(refusalOf({ ip }), ip).toBe("invalid_filter");
    }
  });

  it("applies the same limit to the IPv4 address written in its IPv6 form", () => {
    expect(ipFilterOf("::ffff:192.0.2.255")).toEqual({
      ip: "192.0.2.255",
      kind: "ip",
    });
    expect(refusalOf({ ip: "::ffff:192.0.2.256" })).toBe("invalid_filter");
  });

  it("refuses a fourth group that is longer than three digits", () => {
    expect(refusalOf({ ip: "192.0.2.1000" })).toBe("invalid_filter");
  });
});

describe("the text of an IPv6 address", () => {
  it("accepts hexadecimal digits with colons", () => {
    expect(ipFilterOf("2001:db8::1")).toEqual({
      ip: "2001:db8::1",
      kind: "ip",
    });
    expect(ipFilterOf("2001:DB8::ff")).toEqual({
      ip: "2001:DB8::ff",
      kind: "ip",
    });
  });

  it("refuses text with no colon, even when every character is hexadecimal", () => {
    expect(refusalOf({ ip: "2001db8" })).toBe("invalid_filter");
    expect(refusalOf({ ip: "abcdef" })).toBe("invalid_filter");
  });

  it("refuses text with a colon and a character outside the hexadecimal set", () => {
    expect(refusalOf({ ip: "2001:db8::g" })).toBe("invalid_filter");
    expect(refusalOf({ ip: "2001:db8::1 x" })).toBe("invalid_filter");
  });
});

describe("the years of the window", () => {
  it("accepts a window that starts in the first instant of 2000 (UTC)", () => {
    const request = readOf({
      from: "2000-01-01T00:00:00.000Z",
      to: "2000-01-02T00:00:00.000Z",
      user: "user-1",
    });
    expect(request.from.toISOString()).toBe("2000-01-01T00:00:00.000Z");
  });

  it("refuses a window that starts 1 ms before 2000 (UTC)", () => {
    expect(
      refusalOf({
        from: "1999-12-31T23:59:59.999Z",
        to: "2000-01-02T00:00:00.000Z",
        user: "user-1",
      })
    ).toBe("invalid_window");
  });

  it("accepts a window that ends in the last instant of 2200 (UTC)", () => {
    const request = readOf({
      from: "2200-12-30T00:00:00.000Z",
      to: "2200-12-31T23:59:59.999Z",
      user: "user-1",
    });
    expect(request.to.toISOString()).toBe("2200-12-31T23:59:59.999Z");
  });

  it("refuses a window that ends in the first instant of 2201 (UTC)", () => {
    expect(
      refusalOf({
        from: "2200-12-30T00:00:00.000Z",
        to: "2201-01-01T00:00:00.000Z",
        user: "user-1",
      })
    ).toBe("invalid_window");
  });

  it("takes the year in UTC, not in the offset the operator wrote", () => {
    const accepted = readOf({
      from: "1999-12-31T23:30:00-02:00",
      to: "2000-01-02T00:00:00.000Z",
      user: "user-1",
    });
    expect(accepted.from.toISOString()).toBe("2000-01-01T01:30:00.000Z");
    expect(
      refusalOf({
        from: "2000-01-01T00:30:00+02:00",
        to: "2000-01-02T00:00:00.000Z",
        user: "user-1",
      })
    ).toBe("invalid_window");
    const lastAccepted = readOf({
      from: "2200-12-30T00:00:00.000Z",
      to: "2201-01-01T01:30:00+02:00",
      user: "user-1",
    });
    expect(lastAccepted.to.toISOString()).toBe("2200-12-31T23:30:00.000Z");
    expect(
      refusalOf({
        from: "2200-12-30T00:00:00.000Z",
        to: "2200-12-31T23:30:00-02:00",
        user: "user-1",
      })
    ).toBe("invalid_window");
  });
});

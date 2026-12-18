import { describe, expect, it, vi } from "vitest";
import { limiterKey } from "./auth/abuse-protection";
import type { RateLimitBinding } from "./environment";
import { countIpQuota } from "./ip-quota";

const SECRET = "secret-for-the-quota-test";
const SCOPE = "quota-test-ip";
const ADDRESS = "203.0.113.17";

const requestFrom = (address: string | null) =>
  new Request("https://app.example.test/", {
    headers: address === null ? {} : { "cf-connecting-ip": address },
  });

const limiterAnswering = (success: boolean) => {
  const limit = vi.fn<RateLimitBinding["limit"]>(async () => ({ success }));
  return { limit, limiter: { limit } satisfies RateLimitBinding };
};

describe("countIpQuota", () => {
  it("is unlimited without the binding or without the secret, and counts nothing", async () => {
    const { limit, limiter } = limiterAnswering(true);
    expect(
      await countIpQuota(undefined, SECRET, SCOPE, requestFrom(ADDRESS))
    ).toBe("unlimited");
    expect(
      await countIpQuota(limiter, undefined, SCOPE, requestFrom(ADDRESS))
    ).toBe("unlimited");
    expect(await countIpQuota(limiter, "", SCOPE, requestFrom(ADDRESS))).toBe(
      "unlimited"
    );
    expect(
      await countIpQuota(undefined, SECRET, SCOPE, requestFrom(null))
    ).toBe("unlimited");
    expect(await countIpQuota(limiter, "", SCOPE, requestFrom(null))).toBe(
      "unlimited"
    );
    expect(limit).not.toHaveBeenCalled();
  });

  it("reports no address, without asking the binding, when the request carries none", async () => {
    const { limit, limiter } = limiterAnswering(true);
    expect(await countIpQuota(limiter, SECRET, SCOPE, requestFrom(null))).toBe(
      "no_address"
    );
    expect(
      await countIpQuota(limiter, SECRET, SCOPE, requestFrom("not an address"))
    ).toBe("no_address");
    expect(limit).not.toHaveBeenCalled();
  });

  it("is allowed when the binding says success", async () => {
    const { limiter } = limiterAnswering(true);
    expect(
      await countIpQuota(limiter, SECRET, SCOPE, requestFrom(ADDRESS))
    ).toBe("allowed");
  });

  it("is denied when the binding says the bucket is spent", async () => {
    const { limiter } = limiterAnswering(false);
    expect(
      await countIpQuota(limiter, SECRET, SCOPE, requestFrom(ADDRESS))
    ).toBe("denied");
  });

  it("is unavailable, and does not throw, when the limiter throws", async () => {
    const limiter: RateLimitBinding = {
      limit: () => Promise.reject(new Error("binding down")),
    };
    expect(
      await countIpQuota(limiter, SECRET, SCOPE, requestFrom(ADDRESS))
    ).toBe("unavailable");
  });

  it("sends the binding the keyed hash of the address, never the address", async () => {
    const { limit, limiter } = limiterAnswering(true);
    await countIpQuota(limiter, SECRET, SCOPE, requestFrom(ADDRESS));
    expect(limit).toHaveBeenCalledTimes(1);
    const expected = await limiterKey(SECRET, SCOPE, ADDRESS);
    expect(limit).toHaveBeenCalledWith({ key: expected });
    expect(expected).not.toContain(ADDRESS);
    expect(expected).not.toBe(await limiterKey(SECRET, "other-scope", ADDRESS));
  });

  it("counts an IPv6 address by its /64, as clientIp does", async () => {
    const { limit, limiter } = limiterAnswering(true);
    await countIpQuota(
      limiter,
      SECRET,
      SCOPE,
      requestFrom("2001:db8:1:2:aaaa:bbbb:cccc:dddd")
    );
    await countIpQuota(limiter, SECRET, SCOPE, requestFrom("2001:db8:1:2::1"));
    const [first, second] = limit.mock.calls;
    expect(first?.[0].key).toBe(second?.[0].key);
    expect(first?.[0].key).toBe(
      await limiterKey(SECRET, SCOPE, "2001:db8:1:2::/64")
    );
  });
});

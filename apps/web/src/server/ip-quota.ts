import { limiterKey } from "./auth/abuse-protection";
import { clientIp } from "./client-ip";
import type { RateLimitBinding } from "./environment";

type IpQuotaResult =
  | "unlimited"
  | "no_address"
  | "allowed"
  | "denied"
  | "unavailable";

/**
 * Counts one request against the IP bucket of a scope. The binding is handed only the keyed hash of the
 * address, never the address. Never throws: a failing limiter is `unavailable`, and the route decides
 * whether that opens or closes.
 */
export async function countIpQuota(
  limiter: RateLimitBinding | undefined,
  secret: string | undefined,
  scope: string,
  request: Request
): Promise<IpQuotaResult> {
  if (limiter === undefined || !secret) {
    return "unlimited";
  }
  try {
    const ip = clientIp(request);
    if (ip === undefined) {
      return "no_address";
    }
    const { success } = await limiter.limit({
      key: await limiterKey(secret, scope, ip),
    });
    return success ? "allowed" : "denied";
  } catch {
    return "unavailable";
  }
}

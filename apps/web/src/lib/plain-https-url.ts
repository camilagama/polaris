/**
 * The part both payment-address gates share: an https address with no user, no password and no port, on a host the
 * caller allows. The server is the first gate; this is the second, so an address that got past it (or a forged one)
 * is still not opened. `new URL`, not `URL.parse`, which Safari 16.4 (the floor) lacks.
 */
export function plainHttpsHref(
  value: string,
  hostAllowed: (hostname: string) => boolean
): string | null {
  try {
    const url = new URL(value);
    return url.protocol === "https:" &&
      url.username === "" &&
      url.password === "" &&
      url.port === "" &&
      hostAllowed(url.hostname)
      ? url.href
      : null;
  } catch {
    return null;
  }
}

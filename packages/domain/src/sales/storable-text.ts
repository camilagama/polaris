/**
 * PostgreSQL text cannot hold NUL, and a lone surrogate is silently replaced
 * on write, which would make a replay of the same note look like a different
 * payload. Reject both up front.
 */
export function isStorableText(value: string): boolean {
  if (value.includes("\u0000")) {
    return false;
  }
  try {
    encodeURIComponent(value);
    return true;
  } catch {
    return false;
  }
}

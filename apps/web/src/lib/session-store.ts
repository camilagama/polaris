export type SessionStore = Pick<Storage, "getItem" | "removeItem" | "setItem">;

/** The tab's `sessionStorage`, or null where the browser refuses it (the getter itself throws then). */
export function sessionStore(): SessionStore | null {
  try {
    return window.sessionStorage ?? null;
  } catch {
    return null;
  }
}

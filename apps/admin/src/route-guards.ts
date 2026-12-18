import type { Context, MiddlewareHandler } from "hono";
import type { AdminEnv } from "./app";

export const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const UUID_IN_PATH =
  /[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/gi;
const MAX_BODY_BYTES = 8192;
export const MAX_ID_LENGTH = 128;

type Json = Record<string, unknown>;

/** A JSON object body of reasonable size, or null when the request does not carry one. */
export async function readBody(
  context: Context<AdminEnv>
): Promise<Json | null> {
  const type = context.req.header("content-type") ?? "";
  if (!type.toLowerCase().startsWith("application/json")) {
    return null;
  }
  const text = await context.req.text();
  if (text.length > MAX_BODY_BYTES) {
    return null;
  }
  try {
    const value: unknown = text === "" ? {} : JSON.parse(text);
    return typeof value === "object" && value !== null && !Array.isArray(value)
      ? (value as Json)
      : null;
  } catch {
    return null;
  }
}

/**
 * What `Sec-Fetch-Site` may say of a request the operator's browser makes: from this origin, or typed in the
 * address bar (`none`). `same-site` is refused too: another subdomain of the zone (the store's app, the catalog)
 * is another origin, and a script there must not spend the operator's login. A request without the header (a
 * tool, an old browser) is judged by the rest.
 */
export function fromThisSite(context: Context<AdminEnv>): boolean {
  const site = context.req.header("sec-fetch-site");
  return site === undefined || site === "same-origin" || site === "none";
}

/**
 * A change must say it comes from this origin: the login is a cookie, so a page
 * elsewhere could otherwise make the operator's browser act. The `Origin` header
 * is required (a browser always sends it with a POST, PUT or DELETE; a tool sends
 * the Admin's own), and `Sec-Fetch-Site` must not name another origin.
 */
export const sameOrigin: MiddlewareHandler<AdminEnv> = async (
  context,
  next
) => {
  if (
    context.req.method !== "GET" &&
    (context.req.header("origin") !== new URL(context.req.url).origin ||
      !fromThisSite(context))
  ) {
    return context.json({ error: "forbidden" }, 403);
  }
  await next();
};

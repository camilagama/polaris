import { type LogFields, logger } from "@polaris/observability/logger";
import { describeError, isSqlState } from "@polaris/observability/wide-event";
import type { Context } from "hono";
import { routePath } from "hono/route";
import type { ServerEnv } from "../environment";

/**
 * Structured server-side diagnostics (Workers observability / `wrangler tail`).
 *
 * Only allow-listed, non-personal fields are emitted: request id, route
 * *pattern* (never the concrete URL, query or parameters), method, error class
 * names and provider/SQLSTATE style codes. Error messages, stacks, headers and
 * bodies are never logged because they can echo user input (names, e-mails,
 * SQL parameters). Clients keep receiving generic responses.
 */

const MAX_CAUSE_DEPTH = 4;

/**
 * Hyperdrive answers SQLSTATE 58000 for unrelated faults that only the message tells apart. The message is matched
 * against this closed list and only the code goes out, as `reason`.
 */
const hyperdriveReasons = [
  ["Failed to acquire a connection from the pool", "pool_acquire_timeout"],
  ["Server connection attempt failed", "origin_refused"],
  ["Internal error", "hyperdrive_internal"],
] as const;

interface ChainLink {
  error: unknown;
  summary: ReturnType<typeof describeError>;
}

function summarizeError(error: unknown): ChainLink[] {
  const chain: ChainLink[] = [];
  let current: unknown = error;

  while (chain.length < MAX_CAUSE_DEPTH) {
    chain.push({ error: current, summary: describeError(current) });
    if (typeof current !== "object" || current === null) {
      break;
    }
    const { cause } = current as { cause?: unknown };
    if (cause === undefined || cause === null) {
      break;
    }
    current = cause;
  }

  return chain;
}

/** The first error of the chain with a SQLSTATE (a driver error is often the `cause` of an ORM error), for the database-error alert. */
function sqlStateLinkOf(chain: readonly ChainLink[]): ChainLink | undefined {
  return chain.find(({ summary }) => isSqlState(summary.errorCode));
}

function hyperdriveReasonOf(link: ChainLink | undefined): string | undefined {
  if (link?.summary.errorCode !== "58000") {
    return;
  }
  const { message } = link.error as { message?: unknown };
  const known =
    typeof message === "string"
      ? hyperdriveReasons.find(([start]) => message.startsWith(start))
      : undefined;
  return known?.[1] ?? "unknown_58000";
}

export interface ServerErrorLogInput {
  error: unknown;
  extra?: LogFields;
  method: string;
  requestId: string;
  route: string;
  /** HTTP status of the answer; logged as `httpStatus`. */
  status?: number;
}

export function logServerError(input: ServerErrorLogInput): void {
  const chain = summarizeError(input.error);
  const [top, ...causes] = chain;
  const sqlStateLink = sqlStateLinkOf(chain);

  logger.error("server_error", {
    ...input.extra,
    causes:
      causes.length > 0
        ? causes.map(({ summary }) => ({ ...summary }))
        : undefined,
    errorClass: top?.summary.errorClass,
    errorCode: top?.summary.errorCode,
    httpStatus: input.status,
    method: input.method,
    reason: input.extra?.reason ?? hyperdriveReasonOf(sqlStateLink),
    requestId: input.requestId,
    route: input.route,
    sqlState: sqlStateLink?.summary.errorCode,
  });
}

function honoRoute(context: Context<ServerEnv>): string {
  try {
    return routePath(context, -1);
  } catch {
    return "unknown";
  }
}

export function logServerErrorFromContext(
  context: Context<ServerEnv>,
  error: unknown,
  status: number
): void {
  logServerError({
    error,
    method: context.req.method,
    requestId: context.get("requestId"),
    route: honoRoute(context),
    status,
  });
}

export function logServerEvent(
  event: string,
  context: Context<ServerEnv>,
  fields: LogFields = {}
): void {
  logger.warn(event, {
    ...fields,
    method: context.req.method,
    requestId: context.get("requestId"),
    route: honoRoute(context),
  });
}

import type { Context } from "hono";
import type { ServerEnv } from "./environment";

export type BackgroundTaskRunner = (promise: Promise<unknown>) => void;

export function backgroundTaskRunner(
  context: Context<ServerEnv>
): BackgroundTaskRunner {
  return (promise: Promise<unknown>): void => {
    try {
      context.executionCtx.waitUntil(promise);
    } catch {
      // No ExecutionContext (unit tests): detach the task without an unhandled rejection.
      promise.catch(() => undefined);
    }
  };
}

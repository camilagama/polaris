import type { Context } from "hono";
import { describe, expect, it, vi } from "vitest";
import { backgroundTaskRunner } from "./background-task";
import type { ServerEnv } from "./environment";

const contextWith = (executionCtx: unknown) =>
  ({
    get executionCtx() {
      if (executionCtx instanceof Error) {
        throw executionCtx;
      }
      return executionCtx;
    },
  }) as unknown as Context<ServerEnv>;

const nextMacrotask = () => new Promise<void>((resolve) => setTimeout(resolve));

describe("backgroundTaskRunner", () => {
  it("hands the very same promise to waitUntil", () => {
    const waitUntil = vi.fn();
    const promise = Promise.resolve("done");

    backgroundTaskRunner(contextWith({ waitUntil }))(promise);

    expect(waitUntil).toHaveBeenCalledTimes(1);
    expect(waitUntil.mock.calls[0]?.[0]).toBe(promise);
  });

  it("detaches a rejected task without an unhandled rejection when there is no ExecutionContext", async () => {
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    try {
      const promise = Promise.reject(new Error("background task failed"));

      backgroundTaskRunner(
        contextWith(new Error("This context has no ExecutionContext"))
      )(promise);
      await nextMacrotask();
      await nextMacrotask();
    } finally {
      process.off("unhandledRejection", unhandled);
    }

    expect(unhandled).not.toHaveBeenCalled();
  });
});

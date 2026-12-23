import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { askBuildInfo, takeOver } from "./update-controller";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});

afterEach(() => {
  vi.useRealTimers();
});

/** A worker that keeps the port it was asked on, for the test to answer when it wants. */
function workerAsked() {
  let port: MessagePort | undefined;
  return {
    answer: (data: unknown) => port?.postMessage(data),
    postMessage: (_message: unknown, transfer?: MessagePort[]) => {
      port = transfer?.[0];
    },
  };
}

describe("what a worker answers about its build", () => {
  it.each([
    {
      name: "with no times written and no worker code",
      sent: {
        activatedAt: null,
        id: "abc",
        publishedAt: null,
        seenAt: null,
        urgent: false,
        workerId: null,
      },
    },
    { name: "from a worker that only says its id", sent: { id: "abc" } },
  ])(
    "$name: what is missing stays unknown, never zero, and it is not urgent",
    async ({ sent }) => {
      const worker = workerAsked();
      const answer = askBuildInfo(worker);

      worker.answer(sent);

      // a zero here would read as 1970: a build already settled, and a date on the version line
      await expect(answer).resolves.toEqual({
        activatedAt: null,
        id: "abc",
        publishedAt: null,
        seenAt: null,
        urgent: false,
        workerId: null,
      });
    }
  );

  it("still counts after 1,5 s: a busy phone takes its time", async () => {
    const worker = workerAsked();
    const answer = askBuildInfo(worker);

    await vi.advanceTimersByTimeAsync(1500);
    worker.answer({ id: "abc" });

    await expect(answer).resolves.toMatchObject({ id: "abc" });
  });

  it("is waited for 2 s and no longer", async () => {
    const settled = vi.fn();
    askBuildInfo(workerAsked()).then(settled);

    await vi.advanceTimersByTimeAsync(1999);
    expect(settled).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toHaveBeenCalledWith(null);
  });
});

describe("a new worker that does not take over", () => {
  it("is waited for 5 s, then the page reloads on its own", () => {
    const reload = vi.fn();
    takeOver(
      {
        waiting: {
          addEventListener: () => undefined,
          postMessage: () => undefined,
          state: "installed",
        },
      },
      {
        addEventListener: () => undefined,
        controller: null,
        removeEventListener: () => undefined,
      },
      reload
    );

    vi.advanceTimersByTime(4999);
    expect(reload).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(reload).toHaveBeenCalledTimes(1);
  });
});

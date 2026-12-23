import { describe, expect, it, vi } from "vitest";
import type { BuildInfo } from "./sw";
import type { RegistrationLike, WorkerLike } from "./update-controller";
import { NO_PENDING_WORK, type PendingWork } from "./update-model";
import { createUpdateStore } from "./update-store";

const HOUR = 60 * 60 * 1000;
const NOW = Date.parse("2026-10-28T15:00:00.000Z");

class FakeWorker implements WorkerLike {
  state = "installing";
  readonly messages: unknown[] = [];
  private readonly listeners: (() => void)[] = [];
  addEventListener(_type: "statechange", listener: () => void) {
    this.listeners.push(listener);
  }
  postMessage(message: unknown) {
    this.messages.push(message);
  }
  install() {
    this.state = "installed";
    for (const listener of this.listeners) {
      listener();
    }
  }
}

class FakeRegistration implements RegistrationLike {
  installing: FakeWorker | null = null;
  waiting: FakeWorker | null = null;
  private readonly updateFound: (() => void)[] = [];
  addEventListener(_type: "updatefound", listener: () => void) {
    this.updateFound.push(listener);
  }
  removeEventListener() {
    // the store never stops watching
  }
  /** A new build starts installing, then waits. */
  deliver(worker: FakeWorker) {
    this.installing = worker;
    for (const listener of this.updateFound) {
      listener();
    }
    this.waiting = worker;
    worker.install();
  }
}

const build = (id: string, seenAt: number): BuildInfo => ({
  activatedAt: null,
  id,
  publishedAt: NOW - 24 * HOUR,
  seenAt,
  urgent: false,
  workerId: "w1",
});

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("a newer build that arrives while the queue is being read for a swap", () => {
  it("is not taken in on the age of the one before: it waits its own 2 h", async () => {
    const registration = new FakeRegistration();
    const controller = new FakeWorker();
    const infos = new Map<unknown, BuildInfo>([
      [controller, build("A", NOW - 24 * HOUR)],
    ]);
    const store = createUpdateStore({
      buildInfoOf: (worker) => Promise.resolve(infos.get(worker) ?? null),
      container: {
        addEventListener: () => undefined,
        controller,
        removeEventListener: () => undefined,
      },
      now: () => NOW,
      readGuard: (work) => ({
        keptDrafts: 0,
        openDialogs: 0,
        screensHolding: 0,
        typedFields: 0,
        work,
        writesInFlight: 0,
      }),
      reload: vi.fn(),
    });
    const read = vi.fn(
      (): Promise<PendingWork> => Promise.resolve(NO_PENDING_WORK)
    );
    store.setWorkSource({ read, sync: () => Promise.resolve() });
    await store.attach(registration);
    const settled = new FakeWorker();
    infos.set(settled, build("B", NOW - 3 * HOUR));
    registration.deliver(settled);
    await flush();

    let answerRead: (work: PendingWork) => void = () => undefined;
    read.mockClear();
    read.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answerRead = resolve;
        })
    );
    const swapping = store.trySwap("hidden");
    // the swap is waiting on this read: the newer build arrives in the middle of it
    expect(read).toHaveBeenCalledTimes(1);
    const fresh = new FakeWorker();
    infos.set(fresh, build("C", NOW));
    registration.deliver(fresh);
    await flush();
    answerRead(NO_PENDING_WORK);

    await expect(swapping).resolves.toBe(false);
    expect(fresh.messages).toEqual([]);
    expect(store.getSnapshot().pending?.build?.id).toBe("C");
    await expect(store.trySwap("hidden")).resolves.toBe(false);
  });
});

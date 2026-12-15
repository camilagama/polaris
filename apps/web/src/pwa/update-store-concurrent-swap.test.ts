import { describe, expect, it, vi } from "vitest";
import type { BuildInfo } from "./sw";
import type { SwapState } from "./swap-guard";
import type {
  ContainerLike,
  RegistrationLike,
  WorkerLike,
} from "./update-controller";
import { NO_PENDING_WORK } from "./update-model";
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
  become(state: string) {
    this.state = state;
    for (const listener of this.listeners) {
      listener();
    }
  }
}

class FakeRegistration implements RegistrationLike {
  installing: FakeWorker | null = null;
  waiting: FakeWorker | null = null;
  private updateFound: (() => void)[] = [];
  addEventListener(_type: "updatefound", listener: () => void) {
    this.updateFound.push(listener);
  }
  removeEventListener(_type: "updatefound", listener: () => void) {
    this.updateFound = this.updateFound.filter((item) => item !== listener);
  }
  deliver(worker: FakeWorker): FakeWorker {
    this.installing = worker;
    for (const listener of this.updateFound) {
      listener();
    }
    this.waiting = worker;
    worker.become("installed");
    return worker;
  }
}

class FakeContainer implements ContainerLike {
  controller: FakeWorker | null = new FakeWorker();
  private listeners: (() => void)[] = [];
  addEventListener(_type: "controllerchange", listener: () => void) {
    this.listeners.push(listener);
  }
  removeEventListener(_type: "controllerchange", listener: () => void) {
    this.listeners = this.listeners.filter((item) => item !== listener);
  }
  emit() {
    for (const listener of this.listeners) {
      listener();
    }
  }
}

const build = (id: string, more: Partial<BuildInfo> = {}): BuildInfo => ({
  activatedAt: null,
  id,
  publishedAt: NOW - 24 * HOUR,
  seenAt: NOW - 3 * HOUR,
  urgent: false,
  workerId: "w1",
  ...more,
});

const QUIET: SwapState = {
  keptDrafts: 0,
  openDialogs: 0,
  screensHolding: 0,
  typedFields: 0,
  work: NO_PENDING_WORK,
  writesInFlight: 0,
};

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

async function setup() {
  const registration = new FakeRegistration();
  const container = new FakeContainer();
  const infos = new Map<unknown, BuildInfo | null>();
  infos.set(container.controller, build("A"));
  const reload = vi.fn();
  const store = createUpdateStore({
    buildInfoOf: (worker) => Promise.resolve(infos.get(worker) ?? null),
    container,
    now: () => NOW,
    readGuard: (work) => ({ ...QUIET, work }),
    reload,
  });
  store.setWorkSource({
    read: () => Promise.resolve(NO_PENDING_WORK),
    sync: () => Promise.resolve(),
  });
  await store.attach(registration);
  await flush();
  const waiting = new FakeWorker();
  infos.set(waiting, build("B"));
  registration.deliver(waiting);
  await flush();
  return { container, reload, store, waiting };
}

describe("two moments asked at once while the queue is being read", () => {
  it("only the first one starts the swap: the new worker is told once and the page reloads once", async () => {
    const test = await setup();

    const answers = await Promise.all([
      test.store.trySwap("hidden"),
      test.store.trySwap("hidden"),
    ]);

    expect(answers).toEqual([true, false]);
    expect(test.waiting.messages).toEqual([{ type: "SKIP_WAITING" }]);

    test.container.emit();
    await flush();

    expect(test.reload).toHaveBeenCalledTimes(1);
  });
});

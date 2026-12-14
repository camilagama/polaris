import { describe, expect, it, vi } from "vitest";
import type { BuildInfo } from "./sw";
import type { SwapState } from "./swap-guard";
import type {
  ContainerLike,
  RegistrationLike,
  WorkerLike,
} from "./update-controller";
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
  /** A new build starts installing, then waits. */
  deliver(worker = new FakeWorker()): FakeWorker {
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

/** A build this device saw at `seenAt` (by default 3 h ago, past the settling). */
const build = (
  id: string,
  seenAt: number | null = NOW - 3 * HOUR,
  more: Partial<BuildInfo> = {}
): BuildInfo => ({
  activatedAt: null,
  id,
  publishedAt: NOW - 24 * HOUR,
  seenAt,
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
  let now = NOW;
  const read = vi.fn(
    (): Promise<PendingWork> => Promise.resolve(NO_PENDING_WORK)
  );
  const store = createUpdateStore({
    buildInfoOf: (worker) => Promise.resolve(infos.get(worker) ?? null),
    container,
    now: () => now,
    readGuard: (work) => ({ ...QUIET, work }),
    reload: vi.fn(),
  });
  store.setWorkSource({ read, sync: () => Promise.resolve() });
  await store.attach(registration);
  await flush();
  /** A new build, installed and waiting. */
  const deliver = async (info: BuildInfo | null) => {
    const worker = new FakeWorker();
    infos.set(worker, info);
    registration.deliver(worker);
    await flush();
    return worker;
  };
  return {
    advance: (ms: number) => {
      now += ms;
    },
    deliver,
    finishTakeOver: () => container.emit(),
    read,
    store,
  };
}

describe("when this device first saw a waiting build", () => {
  it("takes the time the worker wrote at install when it is this very instant", async () => {
    const test = await setup();
    await test.deliver(build("B", NOW - 3 * HOUR));
    expect(test.store.getSnapshot().pending?.firstSeenAt).toBe(NOW - 3 * HOUR);
    test.advance(3 * HOUR);
    await test.deliver(build("B", NOW + 3 * HOUR));
    expect(test.store.getSnapshot().pending?.firstSeenAt).toBe(NOW + 3 * HOUR);
  });

  it("keeps the age of the same build when it is delivered again with no time of its own", async () => {
    const test = await setup();
    await test.deliver(build("B", null));
    expect(test.store.getSnapshot().pending?.firstSeenAt).toBe(NOW);
    test.advance(3 * HOUR);
    await test.deliver(build("B", null));
    expect(test.store.getSnapshot().pending?.firstSeenAt).toBe(NOW);
  });

  it("starts the age again for another build that comes from the same worker code", async () => {
    const test = await setup();
    await test.deliver(build("B", null));
    test.advance(3 * HOUR);
    await test.deliver(build("C", null));
    expect(test.store.getSnapshot().pending?.firstSeenAt).toBe(NOW + 3 * HOUR);
  });

  it("starts the age again for the same id when its worker code changed", async () => {
    const test = await setup();
    await test.deliver(build("B", null));
    expect(test.store.getSnapshot().pending?.firstSeenAt).toBe(NOW);
    test.advance(3 * HOUR);
    await test.deliver(build("B", null, { workerId: "w2" }));
    expect(test.store.getSnapshot().pending?.build?.workerId).toBe("w2");
    expect(test.store.getSnapshot().pending?.firstSeenAt).toBe(NOW + 3 * HOUR);
  });
});

describe("a build that arrives while the page is swapping", () => {
  it("does not take the place of the one being swapped in", async () => {
    const test = await setup();
    await test.deliver(build("B"));
    expect(await test.store.trySwap("hidden")).toBe(true);
    expect(test.store.getSnapshot().swapping).toBe(true);

    await test.deliver(build("C"));

    expect(test.store.getSnapshot().pending?.build?.id).toBe("B");
    test.finishTakeOver();
  });

  it("answers a second moment with no, without reading the queue again", async () => {
    const test = await setup();
    await test.deliver(build("B"));
    expect(await test.store.trySwap("hidden")).toBe(true);
    const reads = test.read.mock.calls.length;

    expect(await test.store.trySwap("hidden")).toBe(false);

    expect(test.read).toHaveBeenCalledTimes(reads);
    test.finishTakeOver();
  });
});

describe("a moment with no build waiting", () => {
  it("answers no, without reading the queue", async () => {
    const test = await setup();
    const reads = test.read.mock.calls.length;

    await expect(test.store.trySwap("hidden")).resolves.toBe(false);

    expect(test.read).toHaveBeenCalledTimes(reads);
  });
});

describe("a versão da página sem worker no controle", () => {
  const PAGE: BuildInfo = {
    activatedAt: null,
    id: "pagebuild123",
    publishedAt: NOW - HOUR,
    seenAt: null,
    urgent: false,
    workerId: null,
  };
  const storeOver = (
    container: FakeContainer,
    answers: (worker: unknown) => BuildInfo | null
  ) =>
    createUpdateStore({
      buildInfoOf: (worker) => Promise.resolve(answers(worker)),
      container,
      pageBuild: () => PAGE,
      readGuard: (work) => ({ ...QUIET, work }),
      reload: vi.fn(),
    });

  it("sem controlador, a página já sabe a própria versão, antes de qualquer registro", () => {
    const container = new FakeContainer();
    container.controller = null;
    const store = storeOver(container, () => null);
    expect(store.getSnapshot().current).toEqual(PAGE);
  });

  it("sem controlador, o attach mantém a versão da página", async () => {
    const container = new FakeContainer();
    container.controller = null;
    const store = storeOver(container, () => null);
    await store.attach(new FakeRegistration());
    expect(store.getSnapshot().current).toEqual(PAGE);
  });

  it("com o worker no controle, vale o que ele diz, não a página", async () => {
    const container = new FakeContainer();
    const worker = build("workerbuild1", NOW, { activatedAt: NOW });
    const store = storeOver(container, (asked) =>
      asked === container.controller ? worker : null
    );
    expect(store.getSnapshot().current).toBeNull();
    await store.attach(new FakeRegistration());
    expect(store.getSnapshot().current).toEqual(worker);
  });

  it("com o worker no controle que não responde, vale a versão da página", async () => {
    const container = new FakeContainer();
    const store = storeOver(container, () => null);
    await store.attach(new FakeRegistration());
    expect(store.getSnapshot().current).toEqual(PAGE);
  });

  describe("com um worker esperando", () => {
    const deliverOver = async (waitingBuild: BuildInfo) => {
      const container = new FakeContainer();
      const registration = new FakeRegistration();
      const waiting = new FakeWorker();
      const store = storeOver(container, (asked) =>
        asked === waiting ? waitingBuild : null
      );
      await store.attach(registration);
      registration.deliver(waiting);
      await flush();
      return { store, waiting };
    };

    it("da mesma build da página, assume sem aviso nem recarga", async () => {
      const { store, waiting } = await deliverOver(
        build(PAGE.id, NOW, { workerId: "w1" })
      );
      expect(waiting.messages).toEqual([{ type: "SKIP_WAITING" }]);
      expect(store.getSnapshot().pending).toBeNull();
    });

    it("de outra build, avisa como sempre e não assume", async () => {
      const { store, waiting } = await deliverOver(
        build("otherbuild456", NOW, { workerId: "w1" })
      );
      expect(waiting.messages).toEqual([]);
      expect(store.getSnapshot().pending).toMatchObject({ kind: "waiting" });
    });
  });

  describe("com a versão vinda de um worker sem código de worker", () => {
    it("um worker esperando da mesma build mas com outro código ainda avisa", async () => {
      const container = new FakeContainer();
      const registration = new FakeRegistration();
      const waiting = new FakeWorker();
      const reported = build(PAGE.id, NOW, { workerId: null });
      const store = createUpdateStore({
        buildInfoOf: (worker) =>
          Promise.resolve(
            worker === waiting
              ? build(PAGE.id, NOW, { workerId: "w2" })
              : reported
          ),
        container,
        pageBuild: () => PAGE,
        readGuard: (work) => ({ ...QUIET, work }),
        reload: vi.fn(),
      });
      await store.attach(registration);
      registration.deliver(waiting);
      await flush();
      expect(waiting.messages).toEqual([]);
      expect(store.getSnapshot().pending).toMatchObject({ kind: "waiting" });
    });
  });

  describe("quando um worker passa a controlar a página", () => {
    const takeControl = async (taken: BuildInfo) => {
      const container = new FakeContainer();
      container.controller = null;
      const worker = new FakeWorker();
      const store = storeOver(container, (asked) =>
        asked === worker ? taken : null
      );
      await store.attach(new FakeRegistration());
      container.controller = worker;
      container.emit();
      await flush();
      return store;
    };

    it("da mesma build da página, não marca a página como atrasada", async () => {
      const store = await takeControl(build(PAGE.id, NOW, { workerId: "w1" }));
      expect(store.getSnapshot().pending).toBeNull();
    });

    it("de outra build, a página fica atrasada como sempre", async () => {
      const store = await takeControl(
        build("otherbuild456", NOW, { workerId: "w1" })
      );
      expect(store.getSnapshot().pending).toMatchObject({ kind: "stale" });
    });
  });
});

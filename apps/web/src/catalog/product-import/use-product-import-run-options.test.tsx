// @vitest-environment happy-dom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { firstProductRegistered } from "../../app-shell/first-steps";
import { browserConnection } from "../../lib/browser-connection";
import type { OfflineRuntime } from "../../offline/runtime/offline-runtime";
import type { ImportRun, ImportStop } from "../product-import-send";
import { importTemplateCsv } from "./import-model";
import { useProductImport } from "./use-product-import";

interface RunOptions {
  busy: () => boolean;
  onProgress: () => void;
  retryAfterMs: () => number | null;
  signal: AbortSignal;
}

const runtimeState: { current: OfflineRuntime | null } = { current: null };
const runImport =
  vi.fn<(run: ImportRun, options: RunOptions) => Promise<ImportStop>>();

vi.mock("../../app-shell/first-steps", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../app-shell/first-steps")>()),
  firstProductRegistered: vi.fn(),
}));
vi.mock("../../lib/current-organization", () => ({
  useCurrentOrganization: () => ({
    billingSelfService: false,
    organization: { role: "owner", timezone: "America/Sao_Paulo" },
    organizationId: "org-a",
  }),
}));
vi.mock("../../lib/orpc", () => ({
  orpcClient: {
    billing: { readPlan: () => Promise.resolve(null) },
    product: { namesExisting: () => Promise.resolve({ names: [] }) },
  },
}));
vi.mock("../../offline/runtime/runtime-context", () => ({
  useOfflineRuntime: () => runtimeState.current,
}));
vi.mock("../product-import-send", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../product-import-send")>()),
  runImport: (run: ImportRun, options: RunOptions) => runImport(run, options),
}));

const onEntered = vi.fn();
const PRODUCT_ID = "0b6f4c1e-5d3a-4b7e-9a21-6c8d2f1e3a45";
const unresolved: (() => void)[] = [];

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  unresolved.push(() => resolve({ kind: "done" } as T));
  return { promise, resolve };
}

function mount() {
  let renders = 0;
  const view = renderHook(() => {
    renders += 1;
    return useProductImport({ categories: [], onEntered, online: true });
  });
  return { renders: () => renders, view };
}

type Mounted = ReturnType<typeof mount>["view"];

const stateOf = (view: Mounted) => view.result.current[0];
const actionsOf = (view: Mounted) => view.result.current[1];

async function readAndConfirm(view: Mounted) {
  act(() =>
    actionsOf(view).chooseFile(
      new File([`${importTemplateCsv()}Camiseta\n`], "produtos.csv", {
        type: "text/csv",
      })
    )
  );
  await act(async () => {
    actionsOf(view).readFile();
    await Promise.resolve();
  });
  await waitFor(() => expect(stateOf(view).plan).not.toBeNull());
  act(() => actionsOf(view).confirm());
  await waitFor(() => expect(runImport).toHaveBeenCalledTimes(1));
}

function runOfCall(call: number): ImportRun {
  const run = runImport.mock.calls[call]?.[0];
  if (run === undefined) {
    throw new Error(`runImport não foi chamado na volta ${call}`);
  }
  return run;
}

function optionsOfCall(call: number): RunOptions {
  const options = runImport.mock.calls[call]?.[1];
  if (options === undefined) {
    throw new Error(`runImport não foi chamado na volta ${call}`);
  }
  return options;
}

beforeEach(() => {
  runtimeState.current = null;
  runImport.mockReset();
  onEntered.mockReset();
  vi.mocked(firstProductRegistered).mockReset();
});

afterEach(async () => {
  for (const release of unresolved.splice(0)) {
    release();
  }
  await act(async () => {
    await Promise.resolve();
  });
  cleanup();
  vi.restoreAllMocks();
});

describe("what the import hands to the run that sends the rows", () => {
  it("pauses the run while the tab's sales wait on a busy server", async () => {
    vi.spyOn(browserConnection, "isServerFailing").mockReturnValue(false);
    runtimeState.current = {
      getSnapshot: () => ({
        counts: { pending: 1, sending: 0 },
        reason: "server_busy",
      }),
      retriesQuietly: () => false,
    } as unknown as OfflineRuntime;
    runImport.mockResolvedValue({ kind: "done" } satisfies ImportStop);
    const { view } = mount();

    await readAndConfirm(view);

    expect(optionsOfCall(0).busy()).toBe(true);
  });

  it("does not pause the run when the till is calm", async () => {
    vi.spyOn(browserConnection, "isServerFailing").mockReturnValue(false);
    runImport.mockResolvedValue({ kind: "done" } satisfies ImportStop);
    const { view } = mount();

    await readAndConfirm(view);

    expect(optionsOfCall(0).busy()).toBe(false);
  });

  it("gives the run the Retry-After the connection holds", async () => {
    vi.spyOn(browserConnection, "takeRetryAfterMs").mockReturnValue(7000);
    runImport.mockResolvedValue({ kind: "done" } satisfies ImportStop);
    const { view } = mount();

    await readAndConfirm(view);

    expect(optionsOfCall(0).retryAfterMs()).toBe(7000);
  });

  it("tells the first steps of the store when a product of the run is created", async () => {
    const pending = deferred<ImportStop>();
    runImport.mockReturnValue(pending.promise);
    const { view } = mount();
    await readAndConfirm(view);
    const run = runOfCall(0);
    run.results.set(1, {
      productId: PRODUCT_ID,
      rowNumber: 1,
      status: "created",
    });

    act(() => optionsOfCall(0).onProgress());

    expect(firstProductRegistered).toHaveBeenCalledWith("org-a", PRODUCT_ID);
    await act(async () => {
      pending.resolve({ kind: "done" });
      await pending.promise;
    });
  });

  it("draws the screen again at each progress of the run", async () => {
    const pending = deferred<ImportStop>();
    runImport.mockReturnValue(pending.promise);
    const { renders, view } = mount();
    await readAndConfirm(view);
    const before = renders();

    act(() => optionsOfCall(0).onProgress());

    expect(renders()).toBeGreaterThan(before);
    await act(async () => {
      pending.resolve({ kind: "done" });
      await pending.promise;
    });
  });

  it("measures the pace of a continued run from the rows already answered", async () => {
    runImport.mockImplementationOnce((run: ImportRun) => {
      run.nextIndex = 1;
      return Promise.resolve({ kind: "aborted" } satisfies ImportStop);
    });
    const second = deferred<ImportStop>();
    runImport.mockReturnValueOnce(second.promise);
    const { view } = mount();
    await readAndConfirm(view);
    await waitFor(() => expect(stateOf(view).step.kind).toBe("paused"));

    act(() => actionsOf(view).continueRun());

    await waitFor(() => expect(runImport).toHaveBeenCalledTimes(2));
    expect(stateOf(view).pace?.fromIndex).toBe(1);
    await act(async () => {
      second.resolve({ kind: "done" });
      await second.promise;
    });
  });
});

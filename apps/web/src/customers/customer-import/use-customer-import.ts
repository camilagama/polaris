import type { LocalCustomerReadModel } from "@polaris/contracts";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  type ImportStep,
  stepAfter,
} from "../../catalog/product-import/import-model";
import { IMPORT_CALL_INTERVAL_MS } from "../../catalog/product-import-send";
import { browserConnection } from "../../lib/browser-connection";
import { useCurrentOrganization } from "../../lib/current-organization";
import { orpcClient } from "../../lib/orpc";
import { readWithRetry } from "../../lib/read-with-retry";
import {
  isConnectionFailure,
  readErrorMessage,
  rpcErrorCode,
} from "../../lib/rpc-error";
import { useHoldSwap } from "../../lib/unsent-work";
import { uuidv7 } from "../../lib/uuidv7";
import {
  createOfflineCustomer,
  discardPendingCustomer,
} from "../../offline/customer-create";
import type { OfflineRuntime } from "../../offline/runtime/offline-runtime";
import { useOfflineRuntime } from "../../offline/runtime/runtime-context";
import { useLocalWorkspace } from "../../offline/runtime/use-local-workspace";
import {
  CUSTOMER_FILE_PROBLEM_MESSAGES,
  type CustomerImportPlan,
  type CustomerImportRow,
  type CustomerRowResult,
  type ExistingCustomerContact,
  planCustomerImport,
  readCustomerFile,
  readCustomerFileBytes,
} from "./customer-import-model";

/**
 * The state of one import of customers in the dialog: the file chosen, its plan (read and checked here, nothing sent),
 * and the run that sends it. Everything lives in memory while the page is open: closing the dialog keeps it, leaving
 * the page drops it, and the file never goes to the server (only the rows the plan accepts, one at a time).
 *
 * Each row has its command ID and its customer ID born once, with the run: sending it again after a lost answer, or
 * continuing after a stop, sends the same IDs, and the server replays the command instead of creating twice. Without
 * the offline runtime (the form's other way of saving) the row goes by `customer.create`, which has no key: a row sent
 * again first asks the store whether its phone or e-mail is already there, and counts it as entered when it is.
 *
 * The pace is the one of the import of products (`IMPORT_CALL_INTERVAL_MS`): one row, then the next only after its
 * answer and never sooner than the interval, so the sales of the same session keep their quota. Nothing about the
 * person (name, phone, e-mail) is put in an error, a log or a metric: a failure is read only by its code.
 */

const MAX_ROW_RETRIES = 2;
const MAX_RATE_LIMITED_IN_A_ROW = 3;
const RATE_LIMITED_FALLBACK_MS = 60_000;
const RATE_LIMITED_MIN_MS = 1000;
const RATE_LIMITED_MAX_MS = 120_000;
/** A run that stops with no answer while the connection holds is continued by the screen this many times in a row. */
const AUTO_CONTINUES = 2;

export interface CustomerRunRow extends CustomerImportRow {
  readonly commandId: string;
  readonly customerId: string;
}

export interface CustomerImportRun {
  /** The sends begun for each row (by row number): a send begun again may follow one that went in. */
  readonly attempts: Map<number, number>;
  lastSentAt: number | null;
  /** The index of the first row not answered yet: where a stopped run continues. */
  nextIndex: number;
  readonly results: Map<number, CustomerRowResult>;
  readonly rows: readonly CustomerRunRow[];
  /** The rows left out after a stop with no answer: they may or may not have entered. */
  readonly skipped: Set<number>;
  readonly via: "device" | "server";
}

/** A new run of the accepted rows, every ID named now, once. */
export function createCustomerRun(
  rows: readonly CustomerImportRow[],
  via: CustomerImportRun["via"],
  newId: () => string = () => crypto.randomUUID(),
  newCustomerId: () => string = uuidv7
): CustomerImportRun {
  return {
    attempts: new Map(),
    lastSentAt: null,
    nextIndex: 0,
    results: new Map(),
    rows: rows.map((row) => ({
      ...row,
      commandId: newId(),
      customerId: newCustomerId(),
    })),
    skipped: new Set(),
    via,
  };
}

/** Leaves out the row where a stopped run is, so the rows after it go on. */
export function skipStuckRow(run: CustomerImportRun): void {
  const row = run.rows[run.nextIndex];
  if (row !== undefined) {
    run.skipped.add(row.rowNumber);
    run.nextIndex += 1;
  }
}

export type CustomerImportStop =
  | { kind: "aborted" }
  | { kind: "done" }
  | { error: unknown; kind: "interrupted" }
  | { kind: "rate_limited" }
  | { error: unknown; kind: "refused" };

/** What one row came to; a throw is "no answer" and the row is sent again. */
export type SendRow = (
  row: CustomerRunRow,
  attempt: number,
  signal: AbortSignal | undefined
) => Promise<
  | Exclude<CustomerRowResult, { kind: "refused" }>
  | { code: string | null; kind: "refused" }
>;

export interface CustomerImportDependencies {
  now?: () => number;
  onProgress?: (run: CustomerImportRun) => void;
  retryAfterMs: () => number | null;
  send: SendRow;
  signal?: AbortSignal;
  wait?: (ms: number, signal?: AbortSignal) => Promise<void>;
}

interface Clock {
  now: () => number;
  wait: (ms: number, signal?: AbortSignal) => Promise<void>;
}

function waitFor(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      signal?.removeEventListener("abort", done);
      resolve();
    }
    signal?.addEventListener("abort", done, { once: true });
  });
}

/** A failure with no answer, or one the server may not have finished: the same row is tried again. */
function isTransient(error: unknown): boolean {
  const code = rpcErrorCode(error);
  return (
    isConnectionFailure(error) ||
    code === undefined ||
    code === "SERVICE_UNAVAILABLE" ||
    code === "INTERNAL_SERVER_ERROR" ||
    code === "BAD_GATEWAY" ||
    code === "GATEWAY_TIMEOUT"
  );
}

async function keepPace(
  run: CustomerImportRun,
  clock: Clock,
  signal?: AbortSignal
): Promise<void> {
  if (run.lastSentAt === null) {
    return;
  }
  const elapsed = Math.max(clock.now() - run.lastSentAt, 0);
  if (elapsed < IMPORT_CALL_INTERVAL_MS) {
    await clock.wait(IMPORT_CALL_INTERVAL_MS - elapsed, signal);
  }
}

interface Tries {
  rateLimited: number;
  retries: number;
}

function answerRow(
  run: CustomerImportRun,
  row: CustomerRunRow,
  result: CustomerRowResult
): void {
  run.results.set(row.rowNumber, result);
  run.nextIndex += 1;
}

async function afterFailure(
  input: {
    attempt: number;
    error: unknown;
    row: CustomerRunRow;
    run: CustomerImportRun;
    tries: Tries;
  },
  dependencies: CustomerImportDependencies,
  clock: Clock
): Promise<CustomerImportStop | null> {
  const { attempt, error, row, run, tries } = input;
  if (dependencies.signal?.aborted) {
    return { kind: "aborted" };
  }
  const code = rpcErrorCode(error);
  if (code === "TOO_MANY_REQUESTS") {
    // the refused call ran nothing: it is no send begun, and the same row goes again after the time the server asked
    run.attempts.set(row.rowNumber, attempt);
    tries.rateLimited += 1;
    if (tries.rateLimited >= MAX_RATE_LIMITED_IN_A_ROW) {
      return { kind: "rate_limited" };
    }
    await clock.wait(
      Math.min(
        Math.max(
          dependencies.retryAfterMs() ?? RATE_LIMITED_FALLBACK_MS,
          RATE_LIMITED_MIN_MS
        ),
        RATE_LIMITED_MAX_MS
      ),
      dependencies.signal
    );
    return null;
  }
  if (code === "BAD_REQUEST") {
    answerRow(run, row, { code, kind: "refused" });
    tries.retries = 0;
    return null;
  }
  if (isTransient(error)) {
    tries.retries += 1;
    return tries.retries > MAX_ROW_RETRIES
      ? { error, kind: "interrupted" }
      : null;
  }
  return { error, kind: "refused" };
}

async function tryRow(
  run: CustomerImportRun,
  row: CustomerRunRow,
  dependencies: CustomerImportDependencies,
  clock: Clock,
  tries: Tries
): Promise<CustomerImportStop | null> {
  await keepPace(run, clock, dependencies.signal);
  if (dependencies.signal?.aborted) {
    return { kind: "aborted" };
  }
  run.lastSentAt = clock.now();
  const attempt = run.attempts.get(row.rowNumber) ?? 0;
  run.attempts.set(row.rowNumber, attempt + 1);
  try {
    answerRow(
      run,
      row,
      await dependencies.send(row, attempt, dependencies.signal)
    );
    tries.rateLimited = 0;
    tries.retries = 0;
    dependencies.onProgress?.(run);
    return null;
  } catch (error) {
    return await afterFailure(
      { attempt, error, row, run, tries },
      dependencies,
      clock
    );
  }
}

/** Sends the rows of the run from where it stopped, one at a time, until every row has its answer or it stops. */
export async function runCustomerImport(
  run: CustomerImportRun,
  dependencies: CustomerImportDependencies
): Promise<CustomerImportStop> {
  const clock = {
    now: dependencies.now ?? Date.now,
    wait: dependencies.wait ?? waitFor,
  };
  const tries: Tries = { rateLimited: 0, retries: 0 };
  for (;;) {
    const row = run.rows[run.nextIndex];
    if (row === undefined) {
      return { kind: "done" };
    }
    // biome-ignore lint/performance/noAwaitInLoops: the pace of the import is one row at a time
    const stop = await tryRow(run, row, dependencies, clock, tries);
    if (stop !== null) {
      return stop;
    }
  }
}

/** The form's way of saving with the offline runtime: the command queued with the row's own IDs, sent now. */
export function deviceSender(
  runtime: OfflineRuntime,
  organizationId: string
): SendRow {
  return async (row) => {
    const stores = runtime.context();
    if (!stores || stores.organizationId !== organizationId) {
      throw new Error("offline_runtime_unavailable");
    }
    await createOfflineCustomer({
      deviceId: stores.deviceId,
      input: row.profile,
      lease: stores.lease,
      newCommandId: () => row.commandId,
      newCustomerId: () => row.customerId,
      organizationId,
      outbox: stores.outbox,
      writer: stores.writer,
    });
    await runtime.syncNow({ pull: false });
    const { commands } = await stores.outbox.snapshot();
    const queued = commands.find(
      (command) => command.commandId === row.commandId
    );
    if (queued === undefined) {
      return { kind: "created" };
    }
    if (queued.status === "rejected") {
      await discardPendingCustomer(
        stores.outbox,
        stores.writer,
        row.commandId
      ).catch(() => undefined);
      return { code: queued.rejection?.code ?? null, kind: "refused" };
    }
    throw new Error("customer_not_confirmed");
  };
}

/** The form's way of saving without the runtime: `customer.create`, after asking whether a send begun before went in. */
export function serverSender(organizationId: string): SendRow {
  return async (row, attempt, signal) => {
    const options = signal ? { signal } : {};
    if (attempt > 0) {
      const { matches } = await orpcClient.customer.findPossibleDuplicates(
        {
          email: row.profile.email,
          organizationId,
          phone: row.profile.phone,
        },
        options
      );
      if (matches.length > 0) {
        return { kind: "repeated" };
      }
    }
    await orpcClient.customer.create(
      { ...row.profile, organizationId },
      options
    );
    return { kind: "created" };
  };
}

interface Pace {
  fromIndex: number;
  startedAt: number;
}

export interface CustomerImportState {
  file: File | null;
  /** The problem of the whole file, or of reading the store's customers: said on the step of the file. */
  fileProblem: string | null;
  pace: Pace | null;
  plan: CustomerImportPlan | null;
  reading: boolean;
  run: CustomerImportRun | null;
  step: ImportStep;
}

export interface CustomerImportActions {
  back: () => void;
  chooseFile: (file: File | null) => void;
  confirm: () => void;
  continueRun: () => void;
  finish: () => void;
  readFile: () => void;
  reset: () => void;
  skip: () => void;
  stop: () => void;
}

const INITIAL: CustomerImportState = {
  file: null,
  fileProblem: null,
  pace: null,
  plan: null,
  reading: false,
  run: null,
  step: { kind: "file" },
};

function localContacts(
  rows: readonly LocalCustomerReadModel[]
): ExistingCustomerContact[] {
  return rows.map((row) => ({
    archived: row.archivedAt !== null,
    email: row.email,
    phone: row.phone,
  }));
}

/** Every customer of the store, archived ones included: the server's lists, and this device's rows when it has them. */
async function readStoreCustomers(input: {
  isCurrent: () => boolean;
  local: () => Promise<readonly LocalCustomerReadModel[]> | null;
  organizationId: string;
}): Promise<ExistingCustomerContact[]> {
  const read = (status: "active" | "archived") =>
    readWithRetry(
      (signal) =>
        orpcClient.customer.list(
          { organizationId: input.organizationId, status },
          { signal }
        ),
      { isCurrent: input.isCurrent }
    );
  const [active, archived, local] = await Promise.all([
    read("active"),
    read("archived"),
    input.local() ?? Promise.resolve([]),
  ]);
  return [
    ...active.customers.map(({ email, phone }) => ({
      archived: false,
      email,
      phone,
    })),
    ...archived.customers.map(({ email, phone }) => ({
      archived: true,
      email,
      phone,
    })),
    ...localContacts(local),
  ];
}

type PlanRead = { plan: CustomerImportPlan } | { problem: string };

async function readPlan(input: {
  file: File;
  isCurrent: () => boolean;
  local: () => Promise<readonly LocalCustomerReadModel[]> | null;
  organizationId: string;
}): Promise<PlanRead> {
  const bytes = await readCustomerFileBytes(input.file);
  if (bytes === null) {
    return { problem: CUSTOMER_FILE_PROBLEM_MESSAGES.too_large };
  }
  const read = readCustomerFile(bytes);
  if (read.kind === "problem") {
    return { problem: CUSTOMER_FILE_PROBLEM_MESSAGES[read.problem] };
  }
  const customers =
    read.rows.length === 0
      ? []
      : await readStoreCustomers({
          isCurrent: input.isCurrent,
          local: input.local,
          organizationId: input.organizationId,
        });
  return { plan: planCustomerImport(read, customers) };
}

interface Options {
  /** The run stopped (or ended) with rows answered: the screen reads its customers again. */
  onEntered: () => void;
  online: boolean;
}

export function useCustomerImport({
  onEntered,
  online,
}: Options): [CustomerImportState, CustomerImportActions] {
  const { organizationId } = useCurrentOrganization();
  const workspace = useLocalWorkspace(organizationId);
  const runtime = useOfflineRuntime();
  const [state, setState] = useState<CustomerImportState>(INITIAL);
  const [, setTick] = useState(0);
  const controllerRef = useRef<AbortController | null>(null);
  const abortedForRef = useRef<"offline" | "stopped" | null>(null);
  const onlineRef = useRef(online);
  onlineRef.current = online;
  const enteredRef = useRef(onEntered);
  enteredRef.current = onEntered;
  const workspaceRef = useRef(workspace);
  workspaceRef.current = workspace;
  const runtimeRef = useRef<OfflineRuntime | null>(null);
  runtimeRef.current = runtime;
  const readingRef = useRef(0);

  const chooseFile = useCallback((file: File | null) => {
    readingRef.current += 1;
    setState((current) => ({
      ...current,
      file,
      fileProblem: null,
      plan: null,
      reading: false,
    }));
  }, []);

  const readFile = useCallback(() => {
    const { file } = state;
    if (file === null) {
      return;
    }
    readingRef.current += 1;
    const ask = readingRef.current;
    setState((current) => ({ ...current, fileProblem: null, reading: true }));
    const done = (next: Partial<CustomerImportState>) => {
      if (ask === readingRef.current) {
        setState((current) => ({ ...current, reading: false, ...next }));
      }
    };
    readPlan({
      file,
      isCurrent: () => ask === readingRef.current,
      local: () =>
        workspaceRef.current?.stores.writer.rows("customers") ?? null,
      organizationId,
    })
      .then((read) =>
        "problem" in read
          ? done({ fileProblem: read.problem })
          : done({ plan: read.plan, step: { kind: "preview" } })
      )
      .catch((cause: unknown) =>
        done({ fileProblem: readErrorMessage(cause, "os clientes da loja") })
      );
  }, [organizationId, state]);

  const start = useCallback(
    async (run: CustomerImportRun) => {
      if (controllerRef.current !== null) {
        return;
      }
      const sender =
        run.via === "device" && runtimeRef.current !== null
          ? deviceSender(runtimeRef.current, organizationId)
          : serverSender(organizationId);
      let continues = 0;
      for (;;) {
        const controller = new AbortController();
        controllerRef.current = controller;
        abortedForRef.current = null;
        const fromIndex = run.nextIndex;
        setState((current) => ({
          ...current,
          pace: { fromIndex, startedAt: Date.now() },
          step: { kind: "running" },
        }));
        // biome-ignore lint/performance/noAwaitInLoops: one run at a time; a stop with no answer continues it
        const stop = await runCustomerImport(run, {
          onProgress: () => setTick((count) => count + 1),
          retryAfterMs: browserConnection.takeRetryAfterMs,
          send: sender,
          signal: controller.signal,
        });
        if (controllerRef.current !== controller) {
          return;
        }
        controllerRef.current = null;
        const next = stepAfter(stop, abortedForRef.current, onlineRef.current);
        continues = run.nextIndex > fromIndex ? 1 : continues + 1;
        if (next === "continue" && continues <= AUTO_CONTINUES) {
          continue;
        }
        setState((current) => ({
          ...current,
          step:
            next === "continue"
              ? { kind: "paused", pause: { kind: "interrupted" } }
              : next,
        }));
        runtimeRef.current?.syncNow().catch(() => undefined);
        enteredRef.current();
        return;
      }
    },
    [organizationId]
  );

  const confirm = useCallback(() => {
    if (state.plan === null || state.plan.toSend.length === 0) {
      return;
    }
    const via = workspaceRef.current === null ? "server" : "device";
    const run = createCustomerRun(state.plan.toSend, via);
    setState((current) => ({ ...current, run }));
    start(run).catch(() => undefined);
  }, [start, state.plan]);

  const continueRun = useCallback(() => {
    if (state.run !== null) {
      start(state.run).catch(() => undefined);
    }
  }, [start, state.run]);

  const skip = useCallback(() => {
    if (state.run === null || controllerRef.current !== null) {
      return;
    }
    skipStuckRow(state.run);
    start(state.run).catch(() => undefined);
  }, [start, state.run]);

  const stop = useCallback(() => {
    abortedForRef.current = "stopped";
    controllerRef.current?.abort();
  }, []);

  const running = state.step.kind === "running";
  useEffect(() => {
    if (running && !online) {
      abortedForRef.current = "offline";
      controllerRef.current?.abort();
    }
  }, [online, running]);

  useEffect(
    () => () => {
      readingRef.current += 1;
      const controller = controllerRef.current;
      controllerRef.current = null;
      controller?.abort();
    },
    []
  );

  const reset = useCallback(() => {
    readingRef.current += 1;
    const controller = controllerRef.current;
    controllerRef.current = null;
    controller?.abort();
    setState(INITIAL);
  }, []);

  const back = useCallback(
    () => setState((current) => ({ ...current, step: { kind: "file" } })),
    []
  );
  const finish = useCallback(
    () =>
      setState((current) => ({
        ...current,
        step: { kind: "result", limit: false },
      })),
    []
  );

  useHoldSwap(
    (state.step.kind === "file" && state.file !== null) ||
      state.step.kind === "preview" ||
      state.step.kind === "running" ||
      state.step.kind === "paused"
  );

  const actions = useMemo(
    () => ({
      back,
      chooseFile,
      confirm,
      continueRun,
      finish,
      readFile,
      reset,
      skip,
      stop,
    }),
    [
      back,
      chooseFile,
      confirm,
      continueRun,
      finish,
      readFile,
      reset,
      skip,
      stop,
    ]
  );
  return [state, actions];
}

import type { InventoryBalanceEntryReadModel } from "@polaris/contracts";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { browserConnection } from "../../lib/browser-connection";
import { useCurrentOrganization } from "../../lib/current-organization";
import { calendarDayInTimezone } from "../../lib/dates";
import { orpcClient } from "../../lib/orpc";
import { readWithRetry } from "../../lib/read-with-retry";
import { readErrorMessage } from "../../lib/rpc-error";
import { useHoldSwap } from "../../lib/unsent-work";
import type { OfflineRuntime } from "../../offline/runtime/offline-runtime";
import { useOfflineRuntime } from "../../offline/runtime/runtime-context";
import { waitingChanges } from "../../offline/runtime/sync-status";
import {
  type ImportStep,
  readImportFile,
  stepAfter,
  tillIsFailing,
} from "../product-import/import-model";
import { runImport, skipStuckRow } from "../product-import-send";
import { receiptFileHash } from "./receipt-command-id";
import type { ReceiptPlan } from "./receipt-import-model";
import { previewReceipts, RECEIPT_FILE_PROBLEM_MESSAGES } from "./receipt-rows";
import {
  createReceiptRun,
  type ReceiptRun,
  sendReceipts,
  withCommandIds,
} from "./receipt-send";

/**
 * The state of one entry by spreadsheet in the dialog: the file chosen, its plan (read and checked here, nothing sent),
 * and the run that sends it. It lives in memory while the dialog's page is open, as the import of products does, and
 * the same stops apply: a stop that may have left a row on its way keeps the run, and "Continuar de onde parou" sends the
 * same rows with the same ids (the ones of the plan), so the server answers `replayed` instead of adding twice.
 */

/** A run that stops with no answer while the connection holds is continued by the screen this many times in a row. */
const AUTO_CONTINUES = 2;

const DAY_CHANGED =
  "O dia mudou desde a prévia. Leia o arquivo de novo para ver os saldos de hoje.";

/** The variants of one page of the read of the balances: the server's cap. */
const BALANCES_PAGE = 100;
/** The pages of the read of the balances before giving up: a store never has this many, so a cursor that does not end is a fault. */
const BALANCES_MAX_PAGES = 500;

interface Pace {
  fromIndex: number;
  startedAt: number;
}

export interface ReceiptImportState {
  file: File | null;
  fileProblem: string | null;
  pace: Pace | null;
  plan: ReceiptPlan | null;
  reading: boolean;
  run: ReceiptRun | null;
  step: ImportStep;
}

export interface ReceiptImportActions {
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

function tillFailing(runtime: OfflineRuntime | null): boolean {
  const snapshot = runtime?.getSnapshot() ?? null;
  return tillIsFailing({
    quietRetries: runtime?.retriesQuietly() ?? false,
    reason: snapshot?.reason ?? null,
    serverFailing: browserConnection.isServerFailing(),
    waiting: snapshot ? waitingChanges(snapshot) : 0,
  });
}

const IDLE: ReceiptImportState = {
  file: null,
  fileProblem: null,
  pace: null,
  plan: null,
  reading: false,
  run: null,
  step: { kind: "file" },
};

interface Options {
  online: boolean;
}

export function useReceiptImport({
  online,
}: Options): [ReceiptImportState, ReceiptImportActions] {
  const { organization, organizationId } = useCurrentOrganization();
  const [state, setState] = useState<ReceiptImportState>(IDLE);
  const [, setTick] = useState(0);
  const controllerRef = useRef<AbortController | null>(null);
  const abortedForRef = useRef<"offline" | "stopped" | null>(null);
  const onlineRef = useRef(online);
  onlineRef.current = online;
  const runtimeRef = useRef<OfflineRuntime | null>(null);
  runtimeRef.current = useOfflineRuntime();
  // a read answered after another file was chosen, after the dialog started over, or after the page left, is dropped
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
    const done = (next: Partial<ReceiptImportState>) => {
      if (ask === readingRef.current) {
        setState((current) => ({ ...current, reading: false, ...next }));
      }
    };
    readPlan({
      file,
      isCurrent: () => ask === readingRef.current,
      organizationId,
      today: calendarDayInTimezone(new Date(), organization.timezone),
    })
      .then((read) =>
        "problem" in read
          ? done({ fileProblem: read.problem })
          : done({ plan: read.plan, step: { kind: "preview" } })
      )
      .catch((cause: unknown) =>
        done({ fileProblem: readErrorMessage(cause, "o estoque da loja") })
      );
  }, [organization.timezone, organizationId, state]);

  const start = useCallback(
    async (run: ReceiptRun) => {
      if (controllerRef.current !== null) {
        return; // the run is on its way already: a second start would send its rows twice
      }
      let continues = 0;
      for (;;) {
        const controller = new AbortController();
        controllerRef.current = controller;
        abortedForRef.current = null;
        const fromIndex = run.nextIndex;
        setState((current) => ({
          ...current,
          pace: { fromIndex: run.nextIndex, startedAt: Date.now() },
          step: { kind: "running" },
        }));
        // biome-ignore lint/performance/noAwaitInLoops: one run at a time; a stop with no answer continues it
        const stop = await runImport(run, {
          busy: () => tillFailing(runtimeRef.current),
          onPause: (resumeAt) => {
            if (controllerRef.current === controller) {
              setState((current) => ({
                ...current,
                step:
                  resumeAt === null
                    ? { kind: "running" }
                    : { kind: "paused_busy", resumeAt },
              }));
            }
          },
          onProgress: () => setTick((count) => count + 1),
          organizationId,
          retryAfterMs: browserConnection.takeRetryAfterMs,
          send: (input) => sendReceipts(input, { attempted: run.attempted }),
          signal: controller.signal,
        });
        if (controllerRef.current !== controller) {
          return; // the dialog started over, or the page left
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
        return;
      }
    },
    [organizationId]
  );

  const confirm = useCallback(() => {
    if (state.plan === null || state.plan.ready.length === 0) {
      return;
    }
    if (
      calendarDayInTimezone(new Date(), organization.timezone) !==
      state.plan.today
    ) {
      // the balances and the day of the ids are those of the preview: a new day asks for a new reading
      setState((current) => ({
        ...current,
        fileProblem: DAY_CHANGED,
        plan: null,
        step: { kind: "file" },
      }));
      return;
    }
    const run = createReceiptRun(state.plan.ready, state.plan.today);
    setState((current) => ({ ...current, run }));
    start(run).catch(() => undefined);
  }, [organization.timezone, start, state.plan]);

  const continueRun = useCallback(() => {
    if (state.run !== null) {
      start(state.run).catch(() => undefined);
    }
  }, [start, state.run]);

  const skip = useCallback(() => {
    // only a paused run: the row on its way is never left out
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

  // the connection went during the run: it stops after the row on its way, and waits for "Continuar de onde parou"
  const running =
    state.step.kind === "running" || state.step.kind === "paused_busy";
  useEffect(() => {
    if (running && !online) {
      abortedForRef.current = "offline";
      controllerRef.current?.abort();
    }
  }, [online, running]);

  // the page left: nothing goes on sending without a screen to say it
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
    setState(IDLE);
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
      state.step.kind === "paused_busy" ||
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

type PlanRead = { plan: ReceiptPlan } | { problem: string };

/** Every variant of the store, a page at a time: a name that is on a page not read would be "Produto não encontrado". */
async function readBalances(input: {
  isCurrent: () => boolean;
  organizationId: string;
}): Promise<InventoryBalanceEntryReadModel[]> {
  const entries: InventoryBalanceEntryReadModel[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < BALANCES_MAX_PAGES; page += 1) {
    const at = cursor;
    // biome-ignore lint/performance/noAwaitInLoops: each page's cursor comes from the answer of the one before
    const answer = await readWithRetry(
      (signal) =>
        orpcClient.inventory.listBalances(
          {
            ...(at === undefined ? {} : { cursor: at }),
            limit: BALANCES_PAGE,
            organizationId: input.organizationId,
            productStatus: "all",
          },
          { signal }
        ),
      { isCurrent: input.isCurrent }
    );
    entries.push(...answer.entries);
    if (answer.nextCursor === null) {
      return entries;
    }
    cursor = answer.nextCursor;
  }
  throw new Error("stock_balances_without_end");
}

/** Reads the file here, asks the store for its balances and gives each row its command id: nothing is written. */
async function readPlan(input: {
  file: File;
  isCurrent: () => boolean;
  organizationId: string;
  today: string;
}): Promise<PlanRead> {
  const read = await readImportFile(input.file);
  if (read.kind === "too_large") {
    return { problem: RECEIPT_FILE_PROBLEM_MESSAGES.too_large };
  }
  const balances = await readBalances(input);
  const preview = previewReceipts(read.bytes, balances, input.today);
  if (preview.kind === "problem") {
    return { problem: RECEIPT_FILE_PROBLEM_MESSAGES[preview.problem] };
  }
  const ready = await withCommandIds({
    fileHash: await receiptFileHash(read.bytes),
    organizationId: input.organizationId,
    rows: preview.ready,
    today: input.today,
  });
  return {
    plan: {
      ignoredHeaders: preview.ignoredHeaders,
      ready,
      refused: preview.refused,
      today: input.today,
      total: preview.ready.length + preview.refused.length,
    },
  };
}

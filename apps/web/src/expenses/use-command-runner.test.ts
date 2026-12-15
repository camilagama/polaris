// @vitest-environment happy-dom
import type { ExpenseReadModel } from "@polaris/contracts";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { expenseErrorMessage } from "./expense-errors";
import { type CommandOutcome, useCommandRunner } from "./use-command-runner";

const isOnline = vi.fn();

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  browserConnection: { isOnline: () => isOnline() },
}));

const expenseOf = (id: string) => ({ id }) as unknown as ExpenseReadModel;

const conflict = { code: "CONFLICT" };
const unavailable = { code: "SERVICE_UNAVAILABLE", data: { reason: "other" } };

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, reject, resolve };
}

afterEach(cleanup);

beforeEach(() => {
  isOnline.mockReset();
  isOnline.mockReturnValue(true);
});

describe("useCommandRunner", () => {
  it("offline sends nothing: the command is not called and there is no busy and no notice", async () => {
    isOnline.mockReturnValue(false);
    const command = vi.fn();
    const { result } = renderHook(() => useCommandRunner());
    let outcome: CommandOutcome | undefined;
    await act(async () => {
      outcome = await result.current.run("save", "save", command);
    });
    expect(command).not.toHaveBeenCalled();
    expect(outcome).toBe("failed");
    expect(result.current.busy).toBeNull();
    expect(result.current.feedback).toBeNull();
  });

  it("a text success is busy with the key while it runs, then a success notice", async () => {
    const pending = deferred<string>();
    const { result } = renderHook(() => useCommandRunner());
    let running: Promise<CommandOutcome> = Promise.resolve("failed");
    act(() => {
      running = result.current.run(
        "save:expense-1",
        "save",
        () => pending.promise
      );
    });
    expect(result.current.busy).toBe("save:expense-1");
    await act(async () => {
      pending.resolve("Despesa salva.");
      await running;
    });
    await expect(running).resolves.toBe("ok");
    expect(result.current.feedback).toEqual({
      kind: "success",
      text: "Despesa salva.",
    });
    expect(result.current.busy).toBeNull();
  });

  it("a success with undo hands the expense to the notice", async () => {
    const expense = expenseOf("expense-1");
    const { result } = renderHook(() => useCommandRunner());
    let outcome: CommandOutcome | undefined;
    await act(async () => {
      outcome = await result.current.run("void:expense-1", "void", () =>
        Promise.resolve({ text: "Despesa anulada.", undo: expense })
      );
    });
    expect(outcome).toBe("ok");
    expect(result.current.feedback?.kind).toBe("success");
    expect(result.current.feedback?.text).toBe("Despesa anulada.");
    expect(result.current.feedback?.undo).toBe(expense);
    expect(result.current.busy).toBeNull();
  });

  it("a plain failure keeps the undo that came, so giving back can be tried again", async () => {
    const retryUndo = expenseOf("expense-1");
    const { result } = renderHook(() => useCommandRunner());
    let outcome: CommandOutcome | undefined;
    await act(async () => {
      outcome = await result.current.run(
        "restore:expense-1",
        "restore",
        () => Promise.reject(unavailable),
        retryUndo
      );
    });
    expect(outcome).toBe("failed");
    expect(result.current.feedback?.kind).toBe("error");
    expect(result.current.feedback?.text).toBe(
      expenseErrorMessage(unavailable, "restore")
    );
    expect(result.current.feedback?.undo).toBe(retryUndo);
  });

  it("a conflict drops the undo: the version of the notice is old", async () => {
    const { result } = renderHook(() => useCommandRunner());
    let outcome: CommandOutcome | undefined;
    await act(async () => {
      outcome = await result.current.run(
        "restore:expense-1",
        "restore",
        () => Promise.reject(conflict),
        expenseOf("expense-1")
      );
    });
    expect(outcome).toBe("conflict");
    expect(result.current.feedback).toEqual({
      kind: "error",
      text: "A despesa mudou em outro lugar.",
    });
    expect(result.current.feedback).not.toHaveProperty("undo");

    act(() => {
      result.current.rereadConfirmer()();
    });
    expect(result.current.feedback).toEqual({
      kind: "error",
      text: "A despesa mudou em outro lugar. A lista foi atualizada.",
    });
    expect(result.current.feedback).not.toHaveProperty("undo");
  });

  it("a failure without a retry undo has no undo", async () => {
    const { result } = renderHook(() => useCommandRunner());
    let outcome: CommandOutcome | undefined;
    await act(async () => {
      outcome = await result.current.run("save", "save", () =>
        Promise.reject(unavailable)
      );
    });
    expect(outcome).toBe("failed");
    expect(result.current.feedback).toEqual({
      kind: "error",
      text: expenseErrorMessage(unavailable, "save"),
    });
    expect(result.current.feedback).not.toHaveProperty("undo");
  });

  it("a second run clears the notice of the first while the new command is pending", async () => {
    const { result } = renderHook(() => useCommandRunner());
    await act(async () => {
      await result.current.run("save", "save", () =>
        Promise.resolve("Despesa salva.")
      );
    });
    expect(result.current.feedback?.text).toBe("Despesa salva.");

    const pending = deferred<string>();
    let running: Promise<CommandOutcome> = Promise.resolve("failed");
    act(() => {
      running = result.current.run(
        "void:expense-1",
        "void",
        () => pending.promise
      );
    });
    expect(result.current.busy).toBe("void:expense-1");
    expect(result.current.feedback).toBeNull();
    await act(async () => {
      pending.resolve("Despesa anulada.");
      await running;
    });
    expect(result.current.feedback?.text).toBe("Despesa anulada.");
  });

  it("busy goes back to null when the command rejects", async () => {
    const pending = deferred<string>();
    const { result } = renderHook(() => useCommandRunner());
    let running: Promise<CommandOutcome> = Promise.resolve("ok");
    act(() => {
      running = result.current.run(
        "save:expense-1",
        "save",
        () => pending.promise
      );
    });
    expect(result.current.busy).toBe("save:expense-1");
    await act(async () => {
      pending.reject(unavailable);
      await running;
    });
    await expect(running).resolves.toBe("failed");
    expect(result.current.busy).toBeNull();
  });
});

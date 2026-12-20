// @vitest-environment happy-dom
import type { GoalReadModel } from "@polaris/contracts";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useGoals } from "./use-goals";

const listGoals = vi.fn();
/** The `isCurrent` that each read handed to `readWithRetry`, in the order the reads started. */
const currents: Array<(() => boolean) | undefined> = [];

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    goal: {
      list: (input: unknown, options: unknown) => listGoals(input, options),
    },
  },
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: <T>(
    read: (signal: AbortSignal) => Promise<T>,
    options?: { isCurrent?: () => boolean }
  ) => {
    currents.push(options?.isCurrent);
    return read(new AbortController().signal);
  },
}));

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const answer = { goals: [] as GoalReadModel[] };

function isCurrent(index: number): boolean {
  const check = currents[index];
  if (check === undefined) {
    throw new Error(`a leitura ${index} não passou isCurrent`);
  }
  return check();
}

afterEach(cleanup);

beforeEach(() => {
  listGoals.mockReset();
  currents.length = 0;
});

describe("useGoals: a leitura diz ao repetidor se ainda é a que a tela quer", () => {
  it("a leitura em andamento é a atual, para o repetidor não cancelá-la às 250 ms", () => {
    listGoals.mockReturnValue(deferred<typeof answer>().promise);
    renderHook(() => useGoals("org-a"));

    expect(currents).toHaveLength(1);
    expect(isCurrent(0)).toBe(true);
  });

  it("uma leitura nova tira a atual da anterior, e a nova é a atual", () => {
    listGoals.mockReturnValue(deferred<typeof answer>().promise);
    const { result } = renderHook(() => useGoals("org-a"));
    expect(isCurrent(0)).toBe(true);

    act(() => {
      result.current.reload().catch(() => undefined);
    });

    expect(currents).toHaveLength(2);
    expect(isCurrent(0)).toBe(false);
    expect(isCurrent(1)).toBe(true);
  });

  it("sair da tela tira a leitura em andamento de atual", () => {
    listGoals.mockReturnValue(deferred<typeof answer>().promise);
    const { unmount } = renderHook(() => useGoals("org-a"));
    expect(isCurrent(0)).toBe(true);

    unmount();

    expect(isCurrent(0)).toBe(false);
  });
});

// @vitest-environment happy-dom
import type { GoalReadModel } from "@polaris/contracts";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CHANGE_FAULT_UNKNOWN } from "../lib/rpc-error";
import { useGoalCommands } from "./use-goal-commands";
import { useGoals } from "./use-goals";

const api = vi.hoisted(() => ({
  cancel: vi.fn(),
  create: vi.fn(),
  list: vi.fn(),
  update: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    goal: {
      cancel: (input: unknown) => api.cancel(input),
      create: (input: unknown) => api.create(input),
      list: (input: unknown, options: unknown) => api.list(input, options),
      update: (input: unknown) => api.update(input),
    },
  },
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: <T,>(read: (signal: AbortSignal) => Promise<T>) =>
    read(new AbortController().signal),
}));

const goal = { id: "goal-1", version: 7 } as unknown as GoalReadModel;
const editInput = { name: "Novo nome", target: 500 } as never;
const createInput = { kind: "net_sales" } as never;

type Commands = ReturnType<typeof useGoalCommands>;

const COMMANDS: [string, (commands: Commands) => Promise<string>, string][] = [
  ["criar", (c) => c.create(createInput), "create"],
  ["alterar", (c) => c.update(goal, editInput), "update"],
  ["cancelar", (c) => c.cancel(goal), "cancel"],
];

const IN_DOUBT: [string, unknown][] = [
  ["sem resposta", new TypeError("Failed to fetch")],
  ["500", { status: 500 }],
  ["502", { status: 502 }],
  ["503", { code: "SERVICE_UNAVAILABLE", status: 503 }],
  ["504", { status: 504 }],
  ["corte da plataforma", { data: { reason: "server_failed" }, status: 503 }],
];

async function mountReady() {
  const view = renderHook(() => {
    const goals = useGoals("org-a");
    return { commands: useGoalCommands("org-a", goals.reload), goals };
  });
  await waitFor(() =>
    expect(view.result.current.goals.state.isLoading).toBe(false)
  );
  return view;
}

beforeEach(() => {
  for (const mock of Object.values(api)) {
    mock.mockReset();
  }
  api.list.mockResolvedValue({ goals: [goal] });
});

afterEach(cleanup);

describe("uma escrita de meta em dúvida", () => {
  for (const [label, run, action] of COMMANDS) {
    for (const [kind, error] of IN_DOUBT) {
      it(`${label}, ${kind}: relê a lista uma vez, devolve failed e não reenvia`, async () => {
        api[action as "create"].mockRejectedValue(error);
        const { result } = await mountReady();
        let outcome: unknown;

        await act(async () => {
          outcome = await run(result.current.commands);
        });

        expect(outcome).toBe("failed");
        expect(api.list).toHaveBeenCalledTimes(2);
        expect(api[action as "create"]).toHaveBeenCalledTimes(1);
        expect(result.current.commands.feedback).toEqual({
          kind: "error",
          text: CHANGE_FAULT_UNKNOWN,
        });
        expect(result.current.commands.busy).toBeNull();
      });
    }
  }

  it("o aviso aparece antes da releitura e continua depois dela", async () => {
    api.update.mockRejectedValue({ status: 502 });
    const { result } = await mountReady();
    let finish: (value: { goals: GoalReadModel[] }) => void = () => undefined;
    api.list.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      })
    );

    let finished: Promise<unknown> = Promise.resolve();
    act(() => {
      finished = result.current.commands.update(goal, editInput);
    });
    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2));
    expect(result.current.commands.feedback?.text).toBe(CHANGE_FAULT_UNKNOWN);
    expect(result.current.commands.busy).toBe("update:goal-1");

    await act(async () => {
      finish({ goals: [goal] });
      await finished;
    });

    expect(result.current.commands.feedback?.text).toBe(CHANGE_FAULT_UNKNOWN);
    expect(result.current.commands.busy).toBeNull();
  });

  it("a releitura que falha não muda o aviso nem o resultado", async () => {
    api.create.mockRejectedValue(new TypeError("Failed to fetch"));
    const { result } = await mountReady();
    api.list.mockRejectedValue(new Error("leitura falhou"));
    let outcome: unknown;

    await act(async () => {
      outcome = await result.current.commands.create(createInput);
    });

    expect(outcome).toBe("failed");
    expect(result.current.commands.feedback?.text).toBe(CHANGE_FAULT_UNKNOWN);
  });
});

describe("uma falha comum de escrita", () => {
  for (const [kind, error] of [
    ["erro comum", new Error("boom")],
    ["400", { code: "BAD_REQUEST", status: 400 }],
  ] as [string, unknown][]) {
    it(`${kind}: devolve failed sem reler a lista`, async () => {
      api.update.mockRejectedValue(error);
      const { result } = await mountReady();
      let outcome: unknown;

      await act(async () => {
        outcome = await result.current.commands.update(goal, editInput);
      });

      expect(outcome).toBe("failed");
      expect(api.list).toHaveBeenCalledTimes(1);
    });
  }
});

// @vitest-environment happy-dom
import type { GoalReadModel } from "@polaris/contracts";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GoalCreateInput } from "./goal-model";
import { useGoalCommands } from "./use-goal-commands";

const createGoal = vi.fn();
const cancelGoal = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    goal: {
      cancel: (input: unknown) => cancelGoal(input),
      create: (input: unknown) => createGoal(input),
      update: vi.fn(),
    },
  },
}));

const goal = { id: "goal-1", version: 7 } as unknown as GoalReadModel;
const createInput = { name: "Meta de março" } as unknown as GoalCreateInput;

afterEach(cleanup);

beforeEach(() => {
  createGoal.mockReset();
  cancelGoal.mockReset();
  createGoal.mockResolvedValue({});
  cancelGoal.mockResolvedValue({ changed: true });
});

describe("useGoalCommands: o que vale quando o painel muda", () => {
  it("um comando novo apaga a mensagem do anterior enquanto espera a resposta", async () => {
    const reload = vi.fn().mockResolvedValue(true);
    const { result } = renderHook(() => useGoalCommands("org-a", reload));
    await act(async () => {
      await result.current.create(createInput);
    });
    expect(result.current.feedback).toEqual({
      kind: "success",
      text: "Meta criada.",
    });

    cancelGoal.mockReturnValue(new Promise(() => undefined));
    act(() => {
      result.current.cancel(goal);
    });
    expect(result.current.busy).toBe("cancel:goal-1");
    expect(result.current.feedback).toBeNull();
  });

  it("depois de trocar a loja o comando vai para a loja nova", async () => {
    const reload = vi.fn().mockResolvedValue(true);
    const { result, rerender } = renderHook(
      ({ organizationId }) => useGoalCommands(organizationId, reload),
      { initialProps: { organizationId: "org-a" } }
    );
    rerender({ organizationId: "org-b" });
    await act(async () => {
      await result.current.create(createInput);
    });
    expect(createGoal.mock.calls[0]?.[0]).toMatchObject({
      organizationId: "org-b",
    });
    await act(async () => {
      await result.current.cancel(goal);
    });
    expect(cancelGoal.mock.calls[0]?.[0]).toMatchObject({
      organizationId: "org-b",
    });
  });

  it("depois que a leitura da lista muda, o comando relê pela leitura nova", async () => {
    const oldReload = vi.fn().mockResolvedValue(true);
    const newReload = vi.fn().mockResolvedValue(true);
    const { result, rerender } = renderHook(
      ({ read }) => useGoalCommands("org-a", read),
      { initialProps: { read: oldReload } }
    );
    rerender({ read: newReload });
    await act(async () => {
      await result.current.create(createInput);
    });
    expect(newReload).toHaveBeenCalledTimes(1);
    expect(oldReload).not.toHaveBeenCalled();
  });
});

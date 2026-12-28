// @vitest-environment happy-dom
import type { GoalReadModel } from "@polaris/contracts";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { settleLateRead } from "../lib/late-read-test-support";
import { GoalHistoryBody } from "./goal-history";

const NEVER_CHANGED = "O valor da meta nunca mudou.";
const LOADING = "Carregando o histórico…";

const targetChanges = vi.hoisted(() => vi.fn());

vi.mock("../lib/orpc", () => ({
  orpcClient: { goal: { targetChanges } },
}));

vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));

function holdNextRead() {
  let release: (value: unknown) => void = () => undefined;
  targetChanges.mockReturnValueOnce(
    new Promise((resolve) => {
      release = resolve;
    })
  );
  return { resolve: (value: unknown) => release(value) };
}

const change = (previousTarget: string, newTarget: string) => ({
  changedAt: "2026-11-30T15:00:00.000Z",
  newTarget,
  previousTarget,
});

const history = (version: number) => (
  <GoalHistoryBody
    goal={{ id: "g1", kind: "net_sales", version } as unknown as GoalReadModel}
    open
    organizationId="o1"
    timezone="UTC"
  />
);

async function openHistory() {
  const view = render(history(1));
  await settleLateRead();
  return {
    editGoal: async () => {
      view.rerender(history(2));
      await settleLateRead();
    },
  };
}

const lines = () => screen.queryAllByRole("listitem");
const retry = () => screen.queryByRole("button", { name: "Tentar novamente" });

afterEach(() => {
  cleanup();
  targetChanges.mockReset();
});

describe("o histórico aberto quando a meta muda", () => {
  it("lê de novo e, enquanto espera, mantém a lista sem esqueleto por cima", async () => {
    targetChanges.mockResolvedValueOnce({
      changes: [change("100.00", "200.00")],
    });
    const { editGoal } = await openHistory();
    const read = holdNextRead();

    await editGoal();

    expect(lines()).toHaveLength(1);
    expect(screen.queryByText(LOADING)).toBeNull();

    await settleLateRead(() =>
      read.resolve({
        changes: [change("200.00", "300.00"), change("100.00", "200.00")],
      })
    );

    expect(lines()).toHaveLength(2);
  });

  it("se a nova leitura falha, avisa com Tentar novamente e não apaga a lista já lida", async () => {
    targetChanges.mockResolvedValueOnce({
      changes: [change("100.00", "200.00")],
    });
    const { editGoal } = await openHistory();
    targetChanges.mockRejectedValueOnce(new Error("falha"));

    await editGoal();

    expect(retry()).not.toBeNull();
    expect(lines()).toHaveLength(1);
  });
});

describe("a frase de meta que nunca mudou", () => {
  it("não aparece enquanto o histórico é lido", async () => {
    holdNextRead();

    await openHistory();

    expect(screen.getByText(LOADING)).toBeTruthy();
    expect(screen.queryByText(NEVER_CHANGED)).toBeNull();
  });

  it("não aparece depois de uma leitura que falhou", async () => {
    targetChanges.mockRejectedValueOnce(new Error("falha"));

    await openHistory();

    expect(retry()).not.toBeNull();
    expect(screen.queryByText(NEVER_CHANGED)).toBeNull();
  });
});

describe("o foco de quem já saiu de Tentar novamente", () => {
  it("não é puxado para o histórico quando uma nova leitura tira o aviso", async () => {
    targetChanges.mockRejectedValueOnce(new Error("falha"));
    const { editGoal } = await openHistory();
    const button = screen.getByRole("button", { name: "Tentar novamente" });
    act(() => {
      button.focus();
    });
    expect(document.activeElement).toBe(button);
    act(() => {
      button.blur();
    });
    targetChanges.mockResolvedValueOnce({ changes: [] });

    await editGoal();

    expect(screen.getByText(NEVER_CHANGED)).toBeTruthy();
    expect(document.activeElement).toBe(document.body);
  });
});

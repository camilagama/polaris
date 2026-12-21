// @vitest-environment happy-dom
import type { GoalReadModel } from "@polaris/contracts";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { settleLateRead } from "../lib/late-read-test-support";
import { GoalHistoryBody } from "./goal-history";

const targetChanges = vi.hoisted(() => vi.fn());

vi.mock("../lib/orpc", () => ({
  orpcClient: { goal: { targetChanges } },
}));

vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));

function renderHistory() {
  return render(
    <GoalHistoryBody
      goal={
        { id: "g1", kind: "net_sales", version: 1 } as unknown as GoalReadModel
      }
      open
      organizationId="o1"
      timezone="UTC"
    />
  );
}

afterEach(() => {
  cleanup();
  targetChanges.mockReset();
});

describe("as mudanças da meta quando a leitura falha", () => {
  it("mostra o erro com Tentar novamente e não diz que ainda carrega", async () => {
    targetChanges.mockRejectedValueOnce(new Error("falha"));
    const { container } = renderHistory();
    await settleLateRead();
    expect(
      screen.getByRole("button", { name: "Tentar novamente" })
    ).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByText("Carregando o histórico…")).toBeNull();
    expect(container.querySelector('[data-slot="skeleton"]')).toBeNull();
  });
});

describe("as mudanças da meta que nunca mudou", () => {
  it("diz a frase e não desenha uma lista vazia", async () => {
    targetChanges.mockResolvedValueOnce({ changes: [] });
    const { container } = renderHistory();
    expect(
      await screen.findByText("O valor da meta nunca mudou.")
    ).toBeTruthy();
    expect(container.querySelector("ul")).toBeNull();
  });
});

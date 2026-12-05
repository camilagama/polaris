// @vitest-environment happy-dom
import type { GoalReadModel } from "@polaris/contracts";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GoalHistoryBody } from "./goal-history";

const targetChanges = vi.hoisted(() => vi.fn());

vi.mock("../lib/orpc", () => ({
  orpcClient: { goal: { targetChanges } },
}));

const MONO = /\bfont-mono\b/;

function renderHistory() {
  return render(
    <GoalHistoryBody
      goal={
        { id: "g1", kind: "net_sales", version: 2 } as unknown as GoalReadModel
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

describe("o valor do histórico da meta", () => {
  it("a frase 'de R$ x para R$ y' sai em Geist, sem mono em nenhum nó da linha", async () => {
    targetChanges.mockResolvedValue({
      changes: [
        {
          changedAt: "2026-11-10T12:00:00.000Z",
          newTarget: "6000.00",
          previousTarget: "5000.00",
        },
      ],
    });
    renderHistory();
    const item = await screen.findByRole("listitem");
    expect(item?.textContent).toContain("de R$ 5.000,00 para R$ 6.000,00");
    expect(item?.outerHTML).not.toMatch(MONO);
    expect(item?.querySelector("[class*='tabular-nums']")).not.toBeNull();
  });
});

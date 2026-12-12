import type { GoalReadModel } from "@polaris/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { GoalBlock, goalHelpText } from "./home-goal";
import { RHYTHM_DAYS } from "./home-model";

const active: GoalReadModel = {
  achievedValue: null,
  createdAt: "2026-11-01T12:00:00.000Z",
  endsOn: "2026-11-30",
  id: "0199c2d0-0000-7000-8000-000000000001",
  kind: "net_sales",
  name: null,
  organizationId: "org",
  paused: false,
  progress: {
    percent: "10.00",
    periodEnded: false,
    reached: false,
    value: "500.00",
  },
  settledAt: null,
  startsOn: "2026-11-01",
  status: "active",
  target: "5000.00",
  updatedAt: "2026-11-01T12:00:00.000Z",
  version: 1,
};

const noRetry = () => undefined;

const NON_BREAKING_SPACE = / /g;

function noSalesLine() {
  const html = renderToStaticMarkup(
    <GoalBlock
      block={{ data: [active], status: "ready" }}
      onRetry={noRetry}
      projection={{ kind: "no_sales" }}
      today="2026-11-11"
      view={{ goal: active, kind: "active", others: 0 }}
    />
  );
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(NON_BREAKING_SPACE, " ")
    .replace(/\s+/g, " ");
}

describe("a janela do ritmo da meta no Início", () => {
  it("o (i) da estimativa diz a janela que a conta usa", () => {
    expect(goalHelpText({ kind: "no_sales" }, null)).toContain(
      `últimos ${RHYTHM_DAYS} dias`
    );
  });

  it("a linha sem vendas diz a janela que a conta usa", () => {
    expect(noSalesLine()).toContain(
      `Sem vendas nos últimos ${RHYTHM_DAYS} dias`
    );
  });
});

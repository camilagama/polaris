import type { GoalReadModel } from "@polaris/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { GoalBlock } from "./home-goal";

const PERIOD_ENDED = "O período desta meta acabou.";
const REACHED = "Meta atingida";

const noRetry = () => undefined;

const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const progress = (
  percent: string,
  over: Partial<GoalReadModel["progress"] & object> = {}
) => ({
  percent,
  periodEnded: false,
  reached: false,
  value: "1500.00",
  ...over,
});

const active: GoalReadModel = {
  achievedValue: null,
  createdAt: "2026-11-01T12:00:00.000Z",
  endsOn: "2026-11-30",
  id: "0199c2d0-0000-7000-8000-000000000001",
  kind: "net_sales",
  name: null,
  organizationId: "org",
  paused: false,
  progress: progress("30.0"),
  settledAt: null,
  startsOn: "2026-11-01",
  status: "active",
  target: "5000.00",
  updatedAt: "2026-11-01T12:00:00.000Z",
  version: 1,
};

const view = (goal: GoalReadModel, today: string) =>
  text(
    renderToStaticMarkup(
      <GoalBlock
        block={{ data: [goal], status: "ready" }}
        onRetry={noRetry}
        projection={null}
        today={today}
        view={{ goal, kind: "active", others: 0 }}
      />
    )
  );

describe("a frase sob o anel da meta", () => {
  it("diz que o período acabou quando a meta não foi batida", () => {
    const shown = view(
      { ...active, progress: progress("30.0", { periodEnded: true }) },
      "2026-12-02"
    );
    expect(shown).toContain(PERIOD_ENDED);
    expect(shown).not.toContain(REACHED);
  });

  it("diz que a meta foi atingida, e não que o período acabou, quando as duas coisas valem", () => {
    const shown = view(
      {
        ...active,
        progress: progress("100.0", { periodEnded: true, reached: true }),
      },
      "2026-12-02"
    );
    expect(shown).toContain(REACHED);
    expect(shown).not.toContain(PERIOD_ENDED);
  });

  it("não diz nenhuma das duas com a meta em curso", () => {
    const shown = view(active, "2026-11-19");
    expect(shown).not.toContain(REACHED);
    expect(shown).not.toContain(PERIOD_ENDED);
  });
});

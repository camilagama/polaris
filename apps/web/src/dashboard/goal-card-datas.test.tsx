// @vitest-environment happy-dom
import type { GoalReadModel } from "@polaris/contracts";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SettledGoalCard } from "./goal-card";

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

const NOVEMBER = {
  achievedValue: "900.00",
  createdAt: "2026-11-01T12:00:00.000Z",
  endsOn: "2026-11-30",
  id: "0199c2d0-0000-7000-8000-000000000001",
  kind: "net_sales",
  name: "Novembro",
  organizationId: "org",
  paused: false,
  progress: null,
  settledAt: "2026-12-26T12:00:00.000Z",
  startsOn: "2026-11-01",
  status: "missed",
  target: "1500.00",
  updatedAt: "2026-12-26T12:00:00.000Z",
  version: 1,
} as GoalReadModel;

function cardText(
  overrides: Partial<GoalReadModel> = {},
  timezone = "America/Sao_Paulo"
): string {
  render(
    <SettledGoalCard
      goal={{ ...NOVEMBER, ...overrides }}
      organizationId="org"
      timezone={timezone}
      today="2026-12-26"
    />
  );
  return document.body.textContent?.replaceAll("\u00a0", " ") ?? "";
}

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

describe("a data da meta encerrada", () => {
  it("não atingida: diz o último dia do período, não o dia em que foi liquidada", () => {
    expect(cardText()).toContain("Acabou em 30/11/2026.");
    expect(document.body.textContent).not.toContain("26/12");
  });

  it.each(["America/Sao_Paulo", "Pacific/Kiritimati"])(
    "não atingida, aparelho em fuso à frente e loja em %s: o dia do fim é o mesmo",
    (storeZone) => {
      vi.stubEnv("TZ", "Pacific/Kiritimati");
      expect(cardText({ achievedValue: null }, storeZone)).toContain(
        "Meta não atingida. Acabou em 30/11/2026."
      );
    }
  );

  it("cancelada: diz o dia do cancelamento no fuso da loja", () => {
    expect(
      cardText({
        achievedValue: null,
        settledAt: null,
        status: "cancelled",
        updatedAt: "2026-11-13T01:00:00.000Z",
      })
    ).toContain("Cancelada em 12/11/2026.");
  });
});

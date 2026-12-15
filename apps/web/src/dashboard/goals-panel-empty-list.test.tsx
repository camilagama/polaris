// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GoalsPanel } from "./goals-panel";

/**
 * The Metas tab with no goal at all: the empty state is the only thing on the list. The "Em andamento" label belongs to a
 * list with a goal in progress, never to an empty one.
 */

vi.mock("../lib/current-organization", () => ({
  useCurrentOrganization: () => ({
    organization: { role: "owner", timezone: "America/Sao_Paulo" },
    organizationId: "org-a",
  }),
}));

afterEach(() => {
  cleanup();
});

describe("the Metas tab with no goal", () => {
  it("says 'Nenhuma meta ainda.' and shows no 'Em andamento' label over an empty list", () => {
    render(
      <GoalsPanel
        actionsHost={null}
        goals={{
          reload: () => Promise.resolve(true),
          state: { error: null, goals: [], isLoading: false },
        }}
        month="2026-10"
        organizationId="org-a"
        timezone="America/Sao_Paulo"
        today="2026-10-25"
      />
    );
    expect(screen.getByText("Nenhuma meta ainda.")).toBeTruthy();
    expect(screen.queryByText("Em andamento")).toBeNull();
  });
});

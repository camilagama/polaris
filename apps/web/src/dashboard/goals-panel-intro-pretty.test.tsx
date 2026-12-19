// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GoalsPanel } from "./goals-panel";

vi.mock("../lib/current-organization", () => ({
  useCurrentOrganization: () => ({
    organization: { role: "owner", timezone: "America/Sao_Paulo" },
    organizationId: "org-a",
  }),
}));

afterEach(() => {
  cleanup();
});

describe("the opening line of the Metas tab", () => {
  it("keeps text-pretty, so no word is left alone on the last line", () => {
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
    const line = screen.getByText(
      "Os números das metas também são estimativas."
    );
    expect(line.tagName).toBe("P");
    expect(line.classList.contains("text-pretty")).toBe(true);
  });
});

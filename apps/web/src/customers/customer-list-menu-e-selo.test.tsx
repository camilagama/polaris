// @vitest-environment happy-dom
import type { CustomerReadModel } from "@polaris/contracts";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { CustomerList } from "./customer-list";

const noop = () => undefined;

const base: CustomerReadModel = {
  anonymizedAt: null,
  archivedAt: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  email: null,
  id: "0199c2d0-0000-7000-8000-000000000071",
  name: "Ana Lima",
  notes: null,
  organizationId: "org",
  phone: "11900000001",
  status: "active",
  updatedAt: "2026-10-14T12:00:00.000Z",
  version: 1,
};

afterEach(cleanup);

function renderList(
  customer: CustomerReadModel,
  status: "active" | "archived"
) {
  return render(
    <CustomerList
      count="1 cliente"
      customers={[customer]}
      isLoading={false}
      isOffline={false}
      onAnonymize={noop}
      onArchive={noop}
      onEdit={noop}
      onRestore={noop}
      pendingAction={null}
      query=""
      status={status}
      syncStates={new Map()}
      today="2026-11-21"
      total={1}
      updateStates={new Map()}
    />
  );
}

describe("o menu e o selo da linha de cliente", () => {
  it("Anonimizar… é o item em tom de perigo, e Arquivar não", async () => {
    renderList(base, "active");
    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "Mais ações para Ana Lima" }));
    const anonymize = await screen.findByRole("menuitem", {
      name: "Anonimizar…",
    });
    expect(anonymize.getAttribute("data-variant")).toBe("destructive");
    expect(
      screen
        .getByRole("menuitem", { name: "Arquivar" })
        .getAttribute("data-variant")
    ).toBe("default");
  });

  it("o selo Arquivado é neutro (secondary), não o âmbar de aviso", () => {
    renderList(
      { ...base, archivedAt: "2026-11-01T12:00:00.000Z", status: "archived" },
      "archived"
    );
    expect(
      screen
        .getByText("Arquivado")
        .closest('[data-slot="badge"]')
        ?.getAttribute("data-variant")
    ).toBe("secondary");
  });
});

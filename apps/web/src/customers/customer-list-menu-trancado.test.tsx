// @vitest-environment happy-dom
import type { CustomerReadModel } from "@polaris/contracts";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PendingCustomer } from "../offline/customer-create";
import type { PendingCustomerUpdate } from "../offline/customer-update";
import { CustomerList } from "./customer-list";

const noop = () => undefined;

const ana: CustomerReadModel = {
  anonymizedAt: null,
  archivedAt: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  email: null,
  id: "0199c2d0-0000-7000-8000-000000000081",
  name: "Ana Lima",
  notes: null,
  organizationId: "org",
  phone: "11900000001",
  status: "active",
  updatedAt: "2026-10-14T12:00:00.000Z",
  version: 1,
};

const FIRST_ITEM = "Arquivar";
const ITEMS = [FIRST_ITEM, "Anonimizar…"];
const MENU = { name: "Mais ações para Ana Lima" };
const ALL_OFF = ["true", "true"];

afterEach(cleanup);

function renderAna(
  options: {
    isOffline?: boolean;
    onArchive?: () => void;
    syncStates?: Map<string, PendingCustomer>;
    updateStates?: Map<string, PendingCustomerUpdate>;
  } = {}
) {
  return render(
    <CustomerList
      count="1 cliente"
      customers={[ana]}
      isLoading={false}
      isOffline={options.isOffline ?? false}
      onAnonymize={noop}
      onArchive={options.onArchive ?? noop}
      onEdit={noop}
      onRestore={noop}
      pendingAction={null}
      query=""
      status="active"
      syncStates={options.syncStates ?? new Map()}
      today="2026-11-21"
      total={1}
      updateStates={options.updateStates ?? new Map()}
    />
  );
}

async function offFlags() {
  await screen.findByRole("menuitem", { name: FIRST_ITEM });
  return ITEMS.map((name) =>
    screen.getByRole("menuitem", { name }).getAttribute("aria-disabled")
  );
}

async function openMenu() {
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", MENU));
  return user;
}

describe("Arquivar e Anonimizar… esperam o servidor", () => {
  it("ficam ligados com conexão e com o cadastro já confirmado", async () => {
    const onArchive = vi.fn();
    renderAna({ onArchive });
    const user = await openMenu();
    expect(await offFlags()).not.toContain("true");
    await user.click(screen.getByRole("menuitem", { name: "Arquivar" }));
    expect(onArchive).toHaveBeenCalledTimes(1);
  });

  it("sem conexão ficam desligados e Arquivar não envia nada", async () => {
    const onArchive = vi.fn();
    renderAna({ isOffline: true, onArchive });
    const user = await openMenu();
    expect(await offFlags()).toEqual(ALL_OFF);
    await user.click(screen.getByRole("menuitem", { name: "Arquivar" }));
    expect(onArchive).not.toHaveBeenCalled();
  });

  it("com conexão, mas com o cadastro ainda não enviado, ficam desligados", async () => {
    const onArchive = vi.fn();
    renderAna({
      onArchive,
      syncStates: new Map([[ana.id, { state: "pending" } as PendingCustomer]]),
    });
    const user = await openMenu();
    expect(await offFlags()).toEqual(ALL_OFF);
    await user.click(screen.getByRole("menuitem", { name: "Arquivar" }));
    expect(onArchive).not.toHaveBeenCalled();
  });

  it("com conexão, mas com uma alteração ainda não enviada, ficam desligados", async () => {
    renderAna({
      updateStates: new Map([
        [ana.id, { state: "pending" } as PendingCustomerUpdate],
      ]),
    });
    await openMenu();
    expect(await offFlags()).toEqual(ALL_OFF);
  });
});

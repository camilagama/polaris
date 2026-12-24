// @vitest-environment happy-dom
import type { CustomerReadModel } from "@polaris/contracts";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PendingCustomerUpdate } from "../offline/customer-update";
import { CustomerList } from "./customer-list";

const noop = () => undefined;
const VIEW = "Ver compras";

const ana: CustomerReadModel = {
  anonymizedAt: null,
  archivedAt: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  email: null,
  id: "0199c2d0-0000-7000-8000-000000000081",
  lastPurchaseOn: "2026-11-18",
  name: "Ana Lima",
  notes: null,
  organizationId: "org",
  phone: "11900000001",
  status: "active",
  updatedAt: "2026-10-14T12:00:00.000Z",
  version: 1,
};
const { lastPurchaseOn: _unknown, ...unknownPurchase } = ana;
const archived: CustomerReadModel = {
  ...ana,
  archivedAt: "2026-11-01T12:00:00.000Z",
  status: "archived",
};

afterEach(cleanup);

function renderList(
  customer: CustomerReadModel,
  options: {
    isOffline?: boolean;
    onViewPurchases?: (customer: CustomerReadModel) => void;
    updateStates?: Map<string, PendingCustomerUpdate>;
  }
) {
  render(
    <CustomerList
      count="1 cliente"
      customers={[customer]}
      isLoading={false}
      isOffline={options.isOffline ?? false}
      onAnonymize={noop}
      onArchive={noop}
      onEdit={noop}
      onRestore={noop}
      onViewPurchases={options.onViewPurchases}
      pendingAction={null}
      query=""
      status={customer.status}
      syncStates={new Map()}
      today="2026-11-21"
      total={1}
      updateStates={options.updateStates ?? new Map()}
    />
  );
}

async function menuItems(): Promise<HTMLElement[]> {
  await userEvent
    .setup()
    .click(screen.getByRole("button", { name: "Mais ações para Ana Lima" }));
  return await screen.findAllByRole("menuitem");
}

const names = (items: HTMLElement[]) => items.map((item) => item.textContent);

describe('"Ver compras" no menu do cliente', () => {
  it("é o primeiro item e entrega o cliente da linha", async () => {
    const onViewPurchases = vi.fn();
    renderList(ana, { onViewPurchases });
    const items = await menuItems();
    expect(names(items)).toEqual([VIEW, "Arquivar", "Anonimizar…"]);
    await userEvent.setup().click(items[0] as HTMLElement);
    expect(onViewPurchases).toHaveBeenCalledExactlyOnceWith(ana);
  });

  it("aparece no arquivado com compras", async () => {
    renderList(archived, { onViewPurchases: noop });
    expect(names(await menuItems())).toEqual([
      VIEW,
      "Restaurar",
      "Anonimizar…",
    ]);
  });

  it("aparece quando a última compra não é conhecida (a cópia do aparelho)", async () => {
    renderList(unknownPurchase, { onViewPurchases: noop });
    expect(names(await menuItems())).toContain(VIEW);
  });

  it('não aparece em "Sem compras"', async () => {
    renderList({ ...ana, lastPurchaseOn: null }, { onViewPurchases: noop });
    expect(screen.getByText("Sem compras")).toBeTruthy();
    expect(names(await menuItems())).toEqual(["Arquivar", "Anonimizar…"]);
  });

  it("não aparece para quem não lê vendas", async () => {
    renderList(ana, {});
    expect(names(await menuItems())).toEqual(["Arquivar", "Anonimizar…"]);
  });

  it("não aparece no anonimizado, que não tem menu", () => {
    renderList(
      { ...archived, anonymizedAt: "2026-11-02T12:00:00.000Z", phone: null },
      { onViewPurchases: noop }
    );
    expect(screen.getByText("Anonimizado")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("fica ligado sem conexão e com uma alteração à espera, quando Arquivar fica desligado", async () => {
    const onViewPurchases = vi.fn();
    renderList(ana, {
      isOffline: true,
      onViewPurchases,
      updateStates: new Map([
        [ana.id, { state: "pending" } as PendingCustomerUpdate],
      ]),
    });
    const [view, archive] = await menuItems();
    expect(archive?.getAttribute("aria-disabled")).toBe("true");
    expect(view?.getAttribute("aria-disabled")).not.toBe("true");
    await userEvent.setup().click(view as HTMLElement);
    expect(onViewPurchases).toHaveBeenCalledTimes(1);
  });
});

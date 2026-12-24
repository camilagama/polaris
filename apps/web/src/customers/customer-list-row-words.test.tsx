// @vitest-environment happy-dom
import type { CustomerReadModel } from "@polaris/contracts";
import { cleanup, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, describe, expect, it } from "vitest";
import type { PendingCustomer } from "../offline/customer-create";
import { CustomerList } from "./customer-list";

const noop = () => undefined;
const ana: CustomerReadModel = {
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
const anonymized: CustomerReadModel = {
  ...ana,
  anonymizedAt: "2026-10-15T12:00:00.000Z",
  lastPurchaseOn: "2026-11-18",
  name: "Cliente anonimizado",
  phone: null,
};

function renderList(
  overrides: Partial<ComponentProps<typeof CustomerList>> = {}
) {
  return render(
    <CustomerList
      count="1 cliente"
      customers={[ana]}
      isLoading={false}
      isOffline={false}
      onAnonymize={noop}
      onArchive={noop}
      onEdit={noop}
      onRestore={noop}
      pendingAction={null}
      query=""
      status="active"
      syncStates={new Map()}
      today="2026-11-21"
      total={1}
      updateStates={new Map()}
      {...overrides}
    />
  );
}

/** Whether the screen reader reaches the element: no ancestor takes it out of the tree. */
const isRead = (element: Element) =>
  element.closest('[aria-hidden="true"]') === null;

afterEach(cleanup);

describe("o que a linha do cliente diz", () => {
  it.each([
    ["restore", "Restaurando…"],
    ["anonymize", "Anonimizando…"],
  ])("com %s em curso diz %s", (action, text) => {
    renderList({ pendingAction: `${action}:${ana.id}` });

    expect(screen.getByText(text)).toBeTruthy();
  });

  it("mostra o e-mail de quem não tem telefone", () => {
    renderList({
      customers: [{ ...ana, email: "ana@exemplo.com", phone: null }],
    });

    expect(document.body.textContent).toContain("ana@exemplo.com");
  });

  it("não oferece Editar ao leitor de tela num cliente anonimizado", () => {
    renderList({ customers: [anonymized] });

    expect(document.body.textContent).not.toContain("Editar");
  });

  it("deixa o leitor de tela ler o estado e a última compra do anonimizado", () => {
    renderList({ customers: [anonymized] });

    expect(isRead(screen.getByText("Anonimizado"))).toBe(true);
    expect(isRead(screen.getByText("Última compra há 3 dias"))).toBe(true);
  });

  it("não manda para Pendências um cadastro que só espera envio", () => {
    renderList({
      syncStates: new Map([[ana.id, { state: "pending" } as PendingCustomer]]),
    });

    expect(screen.getByText("Aguardando envio")).toBeTruthy();
    expect(
      screen.queryByRole("link", { name: "Resolver em Pendências" })
    ).toBeNull();
  });
});

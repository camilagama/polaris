// @vitest-environment happy-dom
import type { CustomerReadModel } from "@polaris/contracts";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { CustomerList } from "./customer-list";

const noop = () => undefined;

const base: CustomerReadModel = {
  anonymizedAt: null,
  archivedAt: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  email: null,
  id: "0199c2d0-0000-7000-8000-000000000091",
  name: "Ana Lima",
  notes: null,
  organizationId: "org",
  phone: "11900000001",
  status: "active",
  updatedAt: "2026-10-14T12:00:00.000Z",
  version: 1,
};

afterEach(cleanup);

function variantOf(label: string, customer: CustomerReadModel) {
  render(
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
      status="archived"
      syncStates={new Map()}
      today="2026-11-21"
      total={1}
      updateStates={new Map()}
    />
  );
  return screen
    .getByText(label)
    .closest('[data-slot="badge"]')
    ?.getAttribute("data-variant");
}

describe("o selo Anonimizado da linha de cliente", () => {
  it("é só um contorno, mesmo no cliente que já estava arquivado, e não o cinza do Arquivado", () => {
    expect(
      variantOf("Anonimizado", {
        ...base,
        anonymizedAt: "2026-11-10T12:00:00.000Z",
        archivedAt: "2026-11-01T12:00:00.000Z",
        status: "archived",
      })
    ).toBe("outline");
  });

  it("no cliente anonimizado que ainda estava ativo também é um contorno", () => {
    expect(
      variantOf("Anonimizado", {
        ...base,
        anonymizedAt: "2026-11-10T12:00:00.000Z",
      })
    ).toBe("outline");
  });
});

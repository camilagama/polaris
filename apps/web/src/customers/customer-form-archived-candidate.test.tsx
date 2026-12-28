// @vitest-environment happy-dom
import type { CustomerReadModel } from "@polaris/contracts";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { CustomerForm } from "./customer-form";

const noop = () => undefined;
const keepFocus = () => true;
const SALE_REFUSAL = /Arquivado não recebe venda/;

const ARCHIVED: CustomerReadModel = {
  anonymizedAt: null,
  archivedAt: "2026-02-01T00:00:00.000Z",
  createdAt: "2026-01-01T00:00:00.000Z",
  email: null,
  id: "0199c2d0-0000-7000-8000-000000000001",
  name: "Bia Antiga",
  notes: null,
  organizationId: "org",
  phone: "11900001234",
  status: "archived",
  updatedAt: "2026-01-01T00:00:00.000Z",
  version: 1,
};

afterEach(cleanup);

describe("o cliente parecido arquivado na tela Clientes", () => {
  it("continua podendo ser selecionado, sem falar em venda", () => {
    render(
      <CustomerForm
        contactError={null}
        draft={{ email: "", name: "Bia", notes: "", phone: "11900001234" }}
        duplicateMatches={[{ customer: ARCHIVED, matchedBy: ["phone"] }]}
        editingCustomer={null}
        error={null}
        feedbackRef={null}
        finalFocus={keepFocus}
        isPending={false}
        notice={null}
        onCancel={noop}
        onChange={noop}
        onClosed={noop}
        onCreateAnyway={noop}
        onDismiss={noop}
        onSubmit={noop}
        onUseExisting={noop}
        open
      />
    );

    expect(
      screen.getByRole("button", { name: "Usar existente: Bia Antiga" })
    ).toBeTruthy();
    expect(
      screen.getByText("Selecionar este cadastro não o restaura.")
    ).toBeTruthy();
    expect(screen.queryByText(SALE_REFUSAL)).toBeNull();
  });
});

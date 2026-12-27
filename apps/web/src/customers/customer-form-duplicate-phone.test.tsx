// @vitest-environment happy-dom
import type { CustomerReadModel } from "@polaris/contracts";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CustomerForm } from "./customer-form";

const noop = () => undefined;
const keepFocus = () => true;
const PHONE_LABEL = /^Telefone/;

function candidate(phone: string): CustomerReadModel {
  return {
    anonymizedAt: null,
    archivedAt: null,
    createdAt: "2026-10-14T12:00:00.000Z",
    email: null,
    id: "0199c2d0-0000-7000-8000-000000000001",
    name: "Ana",
    notes: null,
    organizationId: "org",
    phone,
    status: "active",
    updatedAt: "2026-10-14T12:00:00.000Z",
    version: 1,
  };
}

function renderCandidate(customer: CustomerReadModel, typed = "") {
  const onUseExisting = vi.fn();
  render(
    <CustomerForm
      contactError={null}
      draft={{ email: "", name: "", notes: "", phone: typed }}
      duplicateMatches={[{ customer, matchedBy: ["phone"] }]}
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
      onUseExisting={onUseExisting}
      open
    />
  );
  const shown = screen.getByRole("listitem").querySelector("p")?.textContent;
  return { onUseExisting, shown };
}

afterEach(cleanup);

describe("o telefone do cliente parecido", () => {
  it.each([
    ["1130000001", "(11) 3000-0001"],
    ["11900000001", "(11) 90000-0001"],
  ])("%s sai como na lista: %s", (stored, expected) => {
    expect(renderCandidate(candidate(stored)).shown).toBe(expected);
  });

  it.each([
    "351912000000",
    "5511900000001",
    "+55 11 90000-0001",
    "(11) 90000-0001",
  ])("%s sai como foi digitado", (stored) => {
    expect(renderCandidate(candidate(stored)).shown).toBe(stored);
  });

  it("não muda o campo digitado nem o cliente entregue ao 'Usar existente'", () => {
    const customer = candidate("11900000001");
    const { onUseExisting } = renderCandidate(customer, "11900000001");

    expect(screen.getByLabelText<HTMLInputElement>(PHONE_LABEL).value).toBe(
      "11900000001"
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Usar existente: Ana" })
    );
    expect(onUseExisting).toHaveBeenCalledWith(customer);
    expect(customer.phone).toBe("11900000001");
  });
});

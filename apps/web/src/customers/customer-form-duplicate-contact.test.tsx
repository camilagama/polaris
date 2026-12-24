// @vitest-environment happy-dom
import type { CustomerReadModel } from "@polaris/contracts";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { CustomerForm } from "./customer-form";

const noop = () => undefined;
const keepFocus = () => true;

function renderCandidate(phone: string | null, email: string | null) {
  const customer: CustomerReadModel = {
    anonymizedAt: null,
    archivedAt: null,
    createdAt: "2026-10-14T12:00:00.000Z",
    email,
    id: "0199c2d0-0000-7000-8000-000000000001",
    name: "Ana",
    notes: null,
    organizationId: "org",
    phone,
    status: "active",
    updatedAt: "2026-10-14T12:00:00.000Z",
    version: 1,
  };
  render(
    <CustomerForm
      contactError={null}
      draft={{ email: "", name: "", notes: "", phone: "" }}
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
      onUseExisting={noop}
      open
    />
  );
  return screen.getByRole("listitem").querySelector("p")?.textContent;
}

afterEach(cleanup);

describe("o contato do cliente parecido", () => {
  it("só com telefone não deixa ponto separador sobrando", () => {
    expect(renderCandidate("+351 912 000 000", null)).toBe("+351 912 000 000");
  });

  it("só com e-mail não começa por ponto separador", () => {
    expect(renderCandidate(null, "ana@example.com")).toBe("ana@example.com");
  });
});

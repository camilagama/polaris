// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * "Excluir produto": the button that waits for the name says why by pointing to the label of the field, so the screen
 * has one sentence ("Digite o nome do produto para confirmar"), not that one and a second one for the button.
 */
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    product: {
      getVariants: () => Promise.resolve({ variants: [] }),
    },
  },
}));

import { ProductDeleteDialog } from "./product-delete-dialog";
const OLD_REASON = /para habilitar/;
const noop = () => undefined;
const keepFocus = () => true;

const product = {
  archivedAt: "2026-10-14T12:00:00.000Z",
  categoryId: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  deletedAt: null,
  description: null,
  id: "0199c2d0-0000-7000-8000-000000000021",
  name: "Jaqueta de inverno",
  organizationId: "org",
  status: "archived",
  updatedAt: "2026-10-14T12:00:00.000Z",
  version: 3,
} as ProductReadModel;

afterEach(cleanup);

function open(isOffline = false) {
  return render(
    <ProductDeleteDialog
      finalFocus={keepFocus}
      isOffline={isOffline}
      onCancel={noop}
      onConfirm={noop}
      organizationId="org"
      pending={false}
      product={product}
      refusal={null}
      stockHref={null}
    />
  );
}

const LABEL = "Digite o nome do produto para confirmar";

describe("the reason of the locked delete button", () => {
  it("points to the label of the name field, and no other sentence repeats it", async () => {
    open();
    const button = await screen.findByRole("button", {
      name: "Excluir produto",
    });
    expect(button.getAttribute("aria-disabled")).toBe("true");
    const reasonId = button.getAttribute("aria-describedby") ?? "";
    expect(document.getElementById(reasonId)?.textContent).toBe(LABEL);
    expect(document.getElementById(reasonId)?.getAttribute("for")).toBe(
      "product-delete-name"
    );
    expect(screen.getAllByText(LABEL)).toHaveLength(1);
    expect(screen.queryByText(OLD_REASON)).toBeNull();
  });

  it("with the name typed the button has no reason", async () => {
    open();
    const field = await screen.findByLabelText(LABEL);
    await userEvent.type(field, "jaqueta DE inverno");
    const button = screen.getByRole("button", { name: "Excluir produto" });
    await waitFor(() =>
      expect(button.hasAttribute("aria-disabled")).toBe(false)
    );
    expect(button.hasAttribute("aria-describedby")).toBe(false);
  });

  it("Enter with a name that does not match says so in words that are not the label, as an alert", async () => {
    open();
    const field = await screen.findByLabelText(LABEL);
    await userEvent.type(field, "Jaqueta{Enter}");
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toBe(
      "O nome digitado não é igual ao do produto."
    );
    expect(alert.textContent).not.toContain(LABEL);
    fireEvent.change(field, { target: { value: "Jaqueta de" } });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("with no connection the reason stays the connection, not the name", async () => {
    open(true);
    const button = await screen.findByRole("button", {
      name: "Excluir produto",
    });
    expect(
      document.getElementById(button.getAttribute("aria-describedby") ?? "")
        ?.textContent
    ).toBe("Disponível quando houver conexão.");
  });
});

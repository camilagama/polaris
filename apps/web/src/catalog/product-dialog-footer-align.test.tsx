// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FORM_FOOTER_CLASS } from "@/ui/dialog-layout";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { ProductDialog } from "./product-dialog";
import { emptyDraft } from "./product-form";

vi.mock("../lib/orpc", () => ({
  orpcClient: { product: { getVariants: vi.fn() } },
}));

afterEach(cleanup);

const footerClasses = FORM_FOOTER_CLASS.split(" ");
const noop = () => undefined;
const keepFocus = () => true;

function renderEditDialog() {
  const product = {
    id: "p1",
    name: "Camiseta",
    status: "active",
    updatedAt: "2026-10-14T12:00:00.000Z",
  } as ProductReadModel;
  return render(
    <StaticOrganizationProvider
      organization={{ id: "o1", name: "Loja", role: "owner", timezone: "UTC" }}
    >
      <ProductDialog
        categories={[]}
        categoryRefusal={0}
        draft={emptyDraft}
        error={null}
        feedbackRef={null}
        finalFocus={keepFocus}
        focusVariantId={null}
        isOffline={false}
        isPending={false}
        notice={null}
        onCancel={noop}
        onChange={noop}
        onClosed={noop}
        onDismiss={noop}
        onProductUpdated={noop}
        onSubmit={noop}
        onTabChange={noop}
        onUnsentTabsChange={noop}
        onVariantsDraftChange={noop}
        open
        organizationId="o1"
        product={product}
        stockHref="/estoque?produto=p1"
        tab="dados"
        variantsDraft={null}
      />
    </StaticOrganizationProvider>
  );
}

describe("footer of the product dialog from 760 px", () => {
  it("centres 'Ver estoque' on the buttons' line, which the shared footer class leaves to each child", () => {
    renderEditDialog();
    const link = screen.getByRole("link", { name: "Ver estoque" });
    expect(link.classList.contains("md:self-center")).toBe(true);
    expect(link.classList.contains("md:mr-auto")).toBe(true);
    expect(footerClasses).not.toContain("md:self-center");
    expect(footerClasses).not.toContain("md:items-center");
  });

  it("keeps the link and the two buttons in the same footer row", () => {
    renderEditDialog();
    const link = screen.getByRole("link", { name: "Ver estoque" });
    const footer = link.closest('[data-slot="dialog-footer"]');
    expect(footer).not.toBeNull();
    expect(
      footer?.contains(screen.getByRole("button", { name: "Cancelar" }))
    ).toBe(true);
    expect(
      footer?.contains(
        screen.getByRole("button", { name: "Salvar alterações" })
      )
    ).toBe(true);
  });
});

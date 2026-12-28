// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { ProductDialog, type ProductTab } from "./product-dialog";
import { productDraftOf } from "./product-form";

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    product: { getVariants: () => new Promise(() => undefined) },
  },
}));

afterEach(cleanup);

const product = {
  categoryId: null,
  description: null,
  id: "p1",
  name: "Camiseta",
  status: "active",
  updatedAt: "2026-10-14T12:00:00.000Z",
} as ProductReadModel;

const noop = () => undefined;
const keepFocus = () => true;

interface Case {
  isOffline?: boolean;
  isPending?: boolean;
  onDismiss?: () => void;
  stockHref?: string | null;
  tab?: ProductTab;
}

function renderDialog({
  isOffline = false,
  isPending = false,
  onDismiss = noop,
  stockHref = null,
  tab = "variantes",
}: Case) {
  render(
    <StaticOrganizationProvider
      organization={{ id: "o1", name: "Loja", role: "owner", timezone: "UTC" }}
    >
      <ProductDialog
        categories={[]}
        categoryRefusal={0}
        draft={productDraftOf(product)}
        error={null}
        feedbackRef={null}
        finalFocus={keepFocus}
        focusVariantId={null}
        isOffline={isOffline}
        isPending={isPending}
        notice={null}
        onCancel={noop}
        onChange={noop}
        onClosed={noop}
        onDismiss={onDismiss}
        onProductUpdated={noop}
        onSubmit={noop}
        onTabChange={noop}
        onUnsentTabsChange={noop}
        onVariantsDraftChange={noop}
        open
        organizationId="o1"
        product={product}
        stockHref={stockHref}
        tab={tab}
        variantsDraft={null}
      />
    </StaticOrganizationProvider>
  );
}

function footer(): HTMLElement {
  return document.querySelector('[data-slot="dialog-footer"]') as HTMLElement;
}

const footerClose = () =>
  within(footer()).getByRole("button", { name: "Fechar" });

const OFFLINE_LINE = "Não dá para salvar agora.";

describe("rodapé só com Fechar", () => {
  it("fica ao lado de Ver estoque", () => {
    renderDialog({ stockHref: "/inventory?busca=Camiseta" });
    expect(
      within(footer()).getByRole("link", { name: "Ver estoque" })
    ).toBeTruthy();
    expect(within(footer()).getAllByRole("button")).toEqual([footerClose()]);
  });

  it("Fechar usa o mesmo caminho do × e do Esc", async () => {
    const onDismiss = vi.fn();
    renderDialog({ onDismiss });
    await userEvent.click(footerClose());
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("durante um envio fica desligado e não fecha", async () => {
    const onDismiss = vi.fn();
    renderDialog({ isPending: true, onDismiss });
    expect((footerClose() as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(footerClose());
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it("sem conexão na aba Variantes, diz que não dá para salvar", () => {
    renderDialog({ isOffline: true });
    expect(footerClose()).toBeTruthy();
    expect(screen.getByText(OFFLINE_LINE)).toBeTruthy();
  });

  it("sem conexão na aba Dados, a linha e os dois botões ficam", () => {
    renderDialog({ isOffline: true, tab: "dados" });
    expect(screen.getByText(OFFLINE_LINE)).toBeTruthy();
    expect(within(footer()).getAllByRole("button")).toHaveLength(2);
  });
});

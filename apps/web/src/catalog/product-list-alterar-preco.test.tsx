// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PendingProduct } from "../offline/product-create";
import { ProductList } from "./product-list";

const NAME = "Jaqueta";
const ID = "0199c2d0-0000-7000-8000-000000000021";

const variant = (n: number) => ({
  values: [`Opção ${n}`],
  listPrice: "50.00",
  sku: null,
});

const product = (
  overrides: Partial<ProductReadModel> = {}
): ProductReadModel => ({
  archivedAt: null,
  categoryId: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  deletedAt: null,
  description: null,
  id: ID,
  name: NAME,
  organizationId: "org",
  status: "active",
  updatedAt: "2026-10-14T12:00:00.000Z",
  variants: [variant(1)],
  version: 1,
  ...overrides,
});

const noop = () => undefined;
const onManageVariants = vi.fn();

function renderList(
  item: ProductReadModel,
  props: Partial<ComponentProps<typeof ProductList>> = {}
) {
  render(
    <ProductList
      categories={[]}
      count=""
      isLoading={false}
      isOffline={false}
      onArchive={noop}
      onDelete={noop}
      onEdit={noop}
      onManageMedia={noop}
      onManageVariants={onManageVariants}
      onRestore={noop}
      pendingAction={null}
      products={[item]}
      query=""
      status={item.status === "archived" ? "archived" : "active"}
      syncStates={new Map()}
      total={1}
      {...props}
    />
  );
}

async function openMenu() {
  const user = userEvent.setup();
  await user.click(
    screen.getByRole("button", { name: `Mais ações para ${NAME}` })
  );
  return user;
}

const itemNames = () =>
  screen.getAllByRole("menuitem").map((item) => item.textContent);

const priceItem = () =>
  screen.queryByRole("menuitem", { name: "Alterar preço" });

afterEach(() => {
  cleanup();
  onManageVariants.mockReset();
});

describe('"Alterar preço" no menu do produto', () => {
  it("vem em primeiro, antes de Variantes, no produto ativo com uma só variante", async () => {
    renderList(product());
    const user = await openMenu();

    expect(itemNames()).toEqual([
      "Alterar preço",
      "Variantes",
      "Imagens",
      "Arquivar",
    ]);

    await user.click(screen.getByRole("menuitem", { name: "Alterar preço" }));
    expect(onManageVariants).toHaveBeenCalledExactlyOnceWith(product(), true);
  });

  it.each([
    ["com duas variantes", { variants: [variant(1), variant(2)] }],
    ["sem as variantes lidas", { variants: undefined }],
    ["com a lista de variantes vazia", { variants: [] }],
    ["arquivado", { status: "archived" as const }],
  ])("não aparece no produto %s", async (_name, overrides) => {
    renderList(product(overrides));
    await openMenu();

    expect(screen.getByRole("menuitem", { name: "Variantes" })).toBeTruthy();
    expect(priceItem()).toBeNull();
  });

  const unconfirmed = (
    state: PendingProduct["state"]
  ): Partial<ComponentProps<typeof ProductList>> => ({
    syncStates: new Map([
      [
        ID,
        {
          code: null,
          commandId: "00000000-0000-4000-8000-000000000001",
          productId: ID,
          state,
          variantId: "00000000-0000-4000-8000-000000000002",
        },
      ],
    ]),
  });

  it.each<[string, Partial<ComponentProps<typeof ProductList>>]>([
    ["sem conexão", { isOffline: true }],
    ["de um produto aguardando envio", unconfirmed("pending")],
    ["de um produto sendo enviado", unconfirmed("sending")],
    ["de um produto recusado no envio", unconfirmed("rejected")],
  ])("fica desligado %s", async (_name, props) => {
    renderList(product(), props);
    const user = await openMenu();
    const item = screen.getByRole("menuitem", { name: "Alterar preço" });

    expect(item.getAttribute("aria-disabled")).toBe("true");
    await user.click(item);
    expect(onManageVariants).not.toHaveBeenCalled();
  });
});

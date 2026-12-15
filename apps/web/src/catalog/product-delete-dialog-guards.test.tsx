// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const navigate = vi.hoisted(() => vi.fn());

vi.mock("../app-shell/address", () => ({ navigateInApp: navigate }));
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    product: {
      getVariants: () => Promise.resolve({ variants: [{ id: "v1" }] }),
    },
  },
}));

import { ProductDeleteDialog } from "./product-delete-dialog";
import type { ProductDeleteRefusal } from "./product-errors";

const noop = () => undefined;
const keepFocus = () => true;
const STOCK_HREF = "/inventory?busca=Jaqueta%20de%20inverno";
const PRODUCT = {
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
const BALANCE_REFUSAL: ProductDeleteRefusal = {
  reread: false,
  text: "Ainda há saldo em estoque.",
  toStock: true,
};
const ONE_VARIANT = /Este produto libera 1 variante do seu plano\./;
const NAME_FIELD = /Digite o nome do produto/;
const DELETE_BUTTON = { name: /Excluir produto|Excluindo/ };
const STOCK_LINK = { name: "Ver estoque" };

function dialog({
  isOffline = false,
  onConfirm = noop,
  pending = false,
  refusal = null,
}: {
  isOffline?: boolean;
  onConfirm?: () => void;
  pending?: boolean;
  refusal?: ProductDeleteRefusal | null;
}) {
  return (
    <ProductDeleteDialog
      finalFocus={keepFocus}
      isOffline={isOffline}
      onCancel={noop}
      onConfirm={onConfirm}
      organizationId="org"
      pending={pending}
      product={PRODUCT}
      refusal={refusal}
      stockHref={STOCK_HREF}
    />
  );
}

async function typedName() {
  const user = userEvent.setup();
  await screen.findByText(ONE_VARIANT);
  await user.type(await screen.findByLabelText(NAME_FIELD), PRODUCT.name);
  return user;
}

beforeEach(() => {
  navigate.mockReset();
});

afterEach(cleanup);

describe("Excluir produto: o envio com o nome certo", () => {
  it("parado e com conexão, confirma uma vez", async () => {
    const onConfirm = vi.fn();
    render(dialog({ onConfirm }));
    const user = await typedName();
    await user.click(screen.getByRole("button", DELETE_BUTTON));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("sem conexão, tocar em Excluir produto não confirma nada", async () => {
    const onConfirm = vi.fn();
    render(dialog({ isOffline: true, onConfirm }));
    const user = await typedName();
    await user.click(screen.getByRole("button", DELETE_BUTTON));
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("com a exclusão a caminho, enviar o formulário de novo não confirma outra vez", async () => {
    const onConfirm = vi.fn();
    const { rerender } = render(dialog({ onConfirm }));
    await typedName();
    rerender(dialog({ onConfirm, pending: true }));
    const form = screen.getByRole("button", DELETE_BUTTON).closest("form");
    expect(form).not.toBeNull();
    fireEvent.submit(form as HTMLFormElement);
    expect(onConfirm).not.toHaveBeenCalled();
  });
});

describe("Excluir produto: Ver estoque na recusa por saldo", () => {
  it("o toque simples leva ao Estoque dentro do app, sem recarregar", async () => {
    render(dialog({ refusal: BALANCE_REFUSAL }));
    const proceeded = fireEvent.click(screen.getByRole("link", STOCK_LINK));
    expect(proceeded).toBe(false);
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith(STOCK_HREF);
    await screen.findByText(ONE_VARIANT);
  });

  // O clique do meio real chega como `auxclick`, que não passa pelo onClick; este caso prova só a guarda de botão do `isPlainClick`.
  it.each([
    ["click com button 1", { button: 1 }],
    ["Ctrl", { ctrlKey: true }],
    ["Cmd", { metaKey: true }],
    ["Shift", { shiftKey: true }],
    ["Alt", { altKey: true }],
  ])(
    "%s: o toque é do navegador (nova aba ou janela) e o app não navega",
    async (_name, init) => {
      render(dialog({ refusal: BALANCE_REFUSAL }));
      const proceeded = fireEvent.click(
        screen.getByRole("link", STOCK_LINK),
        init
      );
      expect(proceeded).toBe(true);
      expect(navigate).not.toHaveBeenCalled();
      await screen.findByText(ONE_VARIANT);
    }
  );
});

// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProductDeleteDialog } from "./product-delete-dialog";
import type { ProductDeleteRefusal } from "./product-errors";

const getVariants = vi.hoisted(() => vi.fn());

vi.mock("../lib/orpc", () => ({
  orpcClient: { product: { getVariants } },
}));

const noop = () => undefined;
const keepFocus = () => true;
const PRODUCT = {
  id: "0199c2d0-0000-7000-8000-000000000021",
  name: "Jaqueta de inverno",
  status: "archived",
  version: 3,
} as ProductReadModel;
const REFUSAL: ProductDeleteRefusal = {
  reread: false,
  text: "O produto mudou. Confira e tente de novo.",
  toStock: false,
};
const UNKNOWN_COUNT = /Este produto libera as variantes dele do seu plano\./;
const ONE_VARIANT = /Este produto libera 1 variante do seu plano\./;
const ANY_COUNT = /Este produto libera/;
const NAME_FIELD = /Digite o nome do produto/;
const KEEP_ARCHIVED = "Manter arquivado";
const DELETE_BUTTON = { name: /Excluir produto|Excluindo/ };

const dialog = ({
  isOffline = false,
  onConfirm = noop,
  pending = false,
  refusal = null,
}: {
  isOffline?: boolean;
  onConfirm?: () => void;
  pending?: boolean;
  refusal?: ProductDeleteRefusal | null;
} = {}) => (
  <ProductDeleteDialog
    finalFocus={keepFocus}
    isOffline={isOffline}
    onCancel={noop}
    onConfirm={onConfirm}
    organizationId="org"
    pending={pending}
    product={PRODUCT}
    refusal={refusal}
    stockHref="/inventory?busca=Jaqueta"
  />
);

const deleteButton = () => screen.getByRole("button", DELETE_BUTTON);
const nameField = () => screen.getByLabelText(NAME_FIELD) as HTMLInputElement;

async function typeName() {
  const user = userEvent.setup();
  await user.type(await screen.findByLabelText(NAME_FIELD), PRODUCT.name);
  return user;
}

const readSettled = () =>
  act(async () => {
    await Promise.resolve();
  });

afterEach(() => {
  cleanup();
  getVariants.mockReset();
});

describe("Excluir produto: o que se diz das variantes", () => {
  it("leitura que falha diz a frase sem o número e não trava a exclusão", async () => {
    getVariants.mockRejectedValue(new Error("sem resposta"));
    const onConfirm = vi.fn();
    render(dialog({ onConfirm }));

    await screen.findByText(UNKNOWN_COUNT);
    const user = await typeName();
    await user.click(deleteButton());

    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("sem variantes, não fala do plano", async () => {
    getVariants.mockResolvedValue({ variants: [] });
    render(dialog());
    await typeName();
    await waitFor(() =>
      expect(deleteButton().getAttribute("aria-disabled")).toBeNull()
    );

    expect(screen.queryByText(ANY_COUNT)).toBeNull();
  });
});

describe("Excluir produto: enquanto as variantes são lidas", () => {
  it("o botão fica desligado e Enter não exclui", async () => {
    getVariants.mockReturnValue(new Promise(noop));
    const onConfirm = vi.fn();
    render(dialog({ onConfirm }));
    const user = await typeName();

    expect(deleteButton().getAttribute("aria-disabled")).toBe("true");
    await user.type(nameField(), "{Enter}");

    expect(onConfirm).not.toHaveBeenCalled();
  });
});

describe("Excluir produto: sem conexão", () => {
  it("o botão fica desligado mesmo com o nome certo", async () => {
    getVariants.mockResolvedValue({ variants: [{ id: "v1" }] });
    render(dialog({ isOffline: true }));
    await typeName();
    await screen.findByText(ONE_VARIANT);

    expect(deleteButton().getAttribute("aria-disabled")).toBe("true");
  });
});

describe("Excluir produto: depois da recusa", () => {
  it("o foco volta ao campo do nome", async () => {
    getVariants.mockResolvedValue({ variants: [] });
    const view = render(dialog());
    await typeName();

    view.rerender(dialog({ pending: true }));
    // the field is off during the call and loses the focus; happy-dom keeps it there, so the test moves it
    act(() => screen.getByRole("button", { name: KEEP_ARCHIVED }).focus());
    expect(document.activeElement).not.toBe(nameField());
    view.rerender(dialog({ refusal: REFUSAL }));

    expect(document.activeElement).toBe(nameField());
  });

  it("recusa que não é de saldo não oferece Ver estoque", async () => {
    getVariants.mockResolvedValue({ variants: [] });
    render(dialog({ refusal: REFUSAL }));
    await screen.findByText(REFUSAL.text);
    await readSettled();

    expect(screen.queryByRole("link", { name: "Ver estoque" })).toBeNull();
  });
});

// @vitest-environment happy-dom
import type { CategoryReadModel } from "@polaris/contracts";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { emptyDraft, type ProductDraft, ProductForm } from "./product-form";
import {
  PRODUCT_NAME_REQUIRED,
  validateOpening,
} from "./product-opening-model";

const noop = () => undefined;
const DETAILS = /Mais detalhes/;

const category = (id: string, name: string, status: "active" | "archived") =>
  ({ id, name, status }) as CategoryReadModel;

const CATEGORIES = [
  category("c1", "Roupas", "active"),
  category("c2", "Antiga", "archived"),
  category("c3", "Sapatos", "archived"),
];

interface Options {
  categoryRefusal?: number;
  draft?: Partial<ProductDraft>;
  onChange?: (field: keyof ProductDraft, value: string) => void;
  showRequired?: boolean;
}

const form = ({
  categoryRefusal = 0,
  draft = {},
  onChange = noop,
  showRequired = false,
}: Options = {}) => (
  <ProductForm
    categories={CATEGORIES}
    categoryRefusal={categoryRefusal}
    draft={{ ...emptyDraft, ...draft }}
    editing={false}
    onChange={onChange}
    onSubmit={noop}
    showRequired={showRequired}
  />
);

const details = () => screen.getByRole("button", { name: DETAILS });
const input = (id: string) => document.getElementById(id) as HTMLInputElement;
const tick = () =>
  new Promise<void>((resolve) => {
    window.setTimeout(resolve, 0);
  });

afterEach(async () => {
  await tick();
  cleanup();
});

describe("Mais detalhes com o rascunho guardado", () => {
  it.each([
    ["a categoria", { categoryId: "c1" }],
    ["a descrição", { description: "Algodão" }],
  ])("abre quando o rascunho já tem %s", (_name, draft) => {
    render(form({ draft }));
    expect(details().getAttribute("aria-expanded")).toBe("true");
  });
});

describe("a recusa da categoria", () => {
  it("abre os detalhes e leva o foco à categoria", async () => {
    const view = render(form());
    expect(details().getAttribute("aria-expanded")).toBe("false");

    view.rerender(form({ categoryRefusal: 1 }));
    await tick();

    expect(details().getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement?.id).toBe("product-category");
  });

  it("de antes de o formulário abrir não abre os detalhes nem puxa o foco", async () => {
    render(form({ categoryRefusal: 1 }));
    await tick();

    expect(details().getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(document.body);
  });
});

const BAD_DRAFT = { listPrice: "abc", quantity: "1,5", unitCost: "xyz" };
const BAD_ERRORS = validateOpening({ ...emptyDraft, ...BAD_DRAFT }).errors;

const FIELDS = [
  ["preço de tabela", "product-list-price", BAD_ERRORS.listPrice],
  ["quantidade", "product-quantity", BAD_ERRORS.quantity],
  ["custo", "product-unit-cost", BAD_ERRORS.unitCost],
] as const;

describe("os erros do produto novo", () => {
  it("não aparecem antes de tentar salvar", () => {
    render(form({ draft: BAD_DRAFT }));

    expect(screen.queryByText(PRODUCT_NAME_REQUIRED)).toBeNull();
    for (const [name, id, error] of FIELDS) {
      expect(input(id).getAttribute("aria-invalid"), name).not.toBe("true");
      expect(screen.queryByText(error ?? ""), name).toBeNull();
    }
  });

  it.each(FIELDS)(
    "depois de tentar salvar, o campo de %s diz o seu",
    (_name, id, error) => {
      expect(error).toBeTruthy();
      render(form({ draft: BAD_DRAFT, showRequired: true }));

      expect(input(id).getAttribute("aria-invalid")).toBe("true");
      expect(screen.getByText(error ?? "")).toBeTruthy();
    }
  );
});

describe("o que se digita vai para o campo certo", () => {
  it.each([
    ["product-list-price", "listPrice"],
    ["product-quantity", "quantity"],
    ["product-unit-cost", "unitCost"],
  ] as const)("%s grava em %s", (id, field) => {
    const onChange = vi.fn();
    render(form({ onChange }));

    fireEvent.change(input(id), { target: { value: "12" } });

    expect(onChange.mock.calls).toEqual([[field, "12"]]);
  });
});

async function openCategories() {
  const user = userEvent.setup();
  await user.click(screen.getByRole("combobox", { name: "Categoria" }));
  await screen.findByRole("option", { name: "Sem categoria" });
  return user;
}

describe("as categorias oferecidas", () => {
  it("são as ativas e a arquivada que o produto já tem, marcada como arquivada", async () => {
    render(form({ draft: { categoryId: "c2" } }));
    await openCategories();

    expect(
      screen.getAllByRole("option").map((option) => option.textContent)
    ).toEqual(["Sem categoria", "Roupas", "Antiga (arquivada)"]);
  });

  it("Sem categoria limpa a categoria", async () => {
    const onChange = vi.fn();
    render(form({ draft: { categoryId: "c1" }, onChange }));
    const user = await openCategories();

    await user.click(screen.getByRole("option", { name: "Sem categoria" }));

    expect(onChange.mock.calls).toEqual([["categoryId", ""]]);
  });
});

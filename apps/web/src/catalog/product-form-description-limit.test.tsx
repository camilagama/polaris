// @vitest-environment happy-dom
import { MAX_PRODUCT_DESCRIPTION_LENGTH } from "@polaris/domain/catalog/product";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useCallback, useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { emptyDraft, type ProductDraft, ProductForm } from "./product-form";

const noop = () => undefined;
const DESCRIPTION_LABEL = /^Descrição/;
const FIXED_HINT = "Até 5.000 caracteres.";
const LIMIT_TEXT = "Limite de 5.000 caracteres; o que passar disso não entra.";

function Harness({ editing }: { editing: boolean }) {
  const [draft, setDraft] = useState<ProductDraft>({
    ...emptyDraft,
    name: editing ? "Camiseta" : "",
  });
  const handleChange = useCallback(
    (field: keyof ProductDraft, value: string) =>
      setDraft((current) => ({ ...current, [field]: value })),
    []
  );
  return (
    <ProductForm
      categories={[]}
      categoryRefusal={0}
      draft={draft}
      editing={editing}
      onChange={handleChange}
      onSubmit={noop}
      showRequired={false}
    />
  );
}

function description(): HTMLTextAreaElement {
  return screen.getByLabelText(DESCRIPTION_LABEL) as HTMLTextAreaElement;
}

function status(): HTMLElement {
  const region = [...document.querySelectorAll('[role="status"]')].find(
    (node) => node.classList.contains("sr-only")
  );
  if (!(region instanceof HTMLElement)) {
    throw new Error("no sr-only status in the form");
  }
  return region;
}

afterEach(cleanup);

describe("a descrição do produto avisa quando chega ao limite", () => {
  for (const editing of [false, true]) {
    const where = editing ? "Editar produto" : "Novo produto";

    it(`${where}: com um caractere a menos do limite a dica é a fixa e o status está vazio`, async () => {
      const user = userEvent.setup();
      render(<Harness editing={editing} />);
      await user.click(description());
      await user.paste("a".repeat(MAX_PRODUCT_DESCRIPTION_LENGTH - 1));
      expect(description().value).toHaveLength(
        MAX_PRODUCT_DESCRIPTION_LENGTH - 1
      );
      expect(screen.getByText(FIXED_HINT)).toBeTruthy();
      expect(screen.queryByText(LIMIT_TEXT)).toBeNull();
      expect(status().textContent).toBe("");
    });

    it(`${where}: ao colar 5.200 ficam 5.000, a dica muda e o status anuncia a mesma frase; apagar um caractere desfaz`, async () => {
      const user = userEvent.setup();
      render(<Harness editing={editing} />);
      await user.click(description());
      await user.paste("a".repeat(5200));
      expect(description().value).toHaveLength(MAX_PRODUCT_DESCRIPTION_LENGTH);
      expect(screen.queryByText(FIXED_HINT)).toBeNull();
      expect(screen.getAllByText(LIMIT_TEXT)).toHaveLength(2);
      expect(status().textContent).toBe(LIMIT_TEXT);

      await user.keyboard("{Backspace}");
      expect(description().value).toHaveLength(
        MAX_PRODUCT_DESCRIPTION_LENGTH - 1
      );
      expect(screen.getByText(FIXED_HINT)).toBeTruthy();
      expect(screen.queryByText(LIMIT_TEXT)).toBeNull();
      expect(status().textContent).toBe("");
    });
  }
});

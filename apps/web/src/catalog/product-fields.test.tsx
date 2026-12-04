// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { FieldError } from "@/ui/field";
import { ProductTextAreaField, ProductTextField } from "./product-fields";

/**
 * The two fields of the catalog screens, drawn in a browser tree: what the screens that use them rely on and no other
 * test reads. The error under the field, the `autoComplete` default and the `onBlur` are proved through the screens
 * (`product-variants-section-save`, `customer-form-autocomplete`, `product-variants-values-quiet`).
 */
const noop = () => undefined;

afterEach(cleanup);

describe("ProductTextField with the error outside", () => {
  const MESSAGE = "Esse SKU já é de outra variação.";

  it("keeps the field tied to the error the caller draws, and the error appears only there", () => {
    render(
      <div>
        <ProductTextField
          error={MESSAGE}
          errorOutside
          id="sku"
          label="SKU"
          onChange={noop}
          value="A-1"
        />
        <FieldError id="sku-error">{MESSAGE}</FieldError>
      </div>
    );
    const input = screen.getByLabelText("SKU");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    const ids = (input.getAttribute("aria-describedby") ?? "").split(" ");
    expect(ids).toEqual(["sku-error"]);
    expect(document.getElementById("sku-error")?.textContent).toBe(MESSAGE);
    expect(screen.getAllByText(MESSAGE)).toHaveLength(1);
  });

  it("points to the error and to the help, both on screen", () => {
    render(
      <div>
        <ProductTextField
          error={MESSAGE}
          errorOutside
          hint="Código da sua loja."
          id="sku"
          label="SKU"
          onChange={noop}
          value="A-1"
        />
        <FieldError id="sku-error">{MESSAGE}</FieldError>
      </div>
    );
    const ids = (
      screen.getByLabelText("SKU").getAttribute("aria-describedby") ?? ""
    ).split(" ");
    expect([...ids].sort()).toEqual(["sku-error", "sku-hint"]);
    for (const id of ids) {
      expect(document.getElementById(id)).not.toBeNull();
    }
  });
});

describe("ProductTextAreaField", () => {
  const area = (rows?: number) => (
    <ProductTextAreaField
      id="notes"
      label="Descrição"
      onChange={noop}
      rows={rows}
      value=""
    />
  );

  it("has three rows unless the screen asks for another height", () => {
    render(area());
    expect(screen.getByLabelText("Descrição").getAttribute("rows")).toBe("3");
  });

  it("hands the rows the screen asks for to the textarea", () => {
    render(area(6));
    expect(screen.getByLabelText("Descrição").getAttribute("rows")).toBe("6");
  });
});

describe("the Opcional seal beside the label", () => {
  it("is separated from the text of an optional input by a space", () => {
    render(
      <ProductTextField
        id="name"
        label="Nome"
        onChange={noop}
        optional
        value=""
      />
    );
    expect(document.querySelector("label")?.textContent).toBe("Nome Opcional");
  });

  it("is separated from the text of an optional textarea by a space", () => {
    render(
      <ProductTextAreaField
        id="notes"
        label="Descrição"
        onChange={noop}
        optional
        value=""
      />
    );
    expect(document.querySelector("label")?.textContent).toBe(
      "Descrição Opcional"
    );
  });

  it("is not drawn on a required input or textarea", () => {
    render(
      <>
        <ProductTextField id="name" label="Nome" onChange={noop} value="" />
        <ProductTextAreaField
          id="notes"
          label="Descrição"
          onChange={noop}
          value=""
        />
      </>
    );
    expect(document.body.textContent).not.toContain("Opcional");
  });
});

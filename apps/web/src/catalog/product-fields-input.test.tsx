// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ProductTextAreaField, ProductTextField } from "./product-fields";

const noop = () => undefined;

afterEach(cleanup);

describe("an address or a handle typed on a phone", () => {
  const show = () =>
    render(
      <ProductTextField
        autoCapitalize="none"
        id="slug"
        label="Endereço"
        onChange={noop}
        spellCheck={false}
        value="minha-loja"
      />
    );

  it("asks the keyboard not to capitalize it", () => {
    show();
    expect(
      screen.getByLabelText("Endereço").getAttribute("autocapitalize")
    ).toBe("none");
  });

  it("is not marked as a misspelled word", () => {
    show();
    expect(screen.getByLabelText("Endereço").getAttribute("spellcheck")).toBe(
      "false"
    );
  });
});

describe("a text area the screen turned off while it saves", () => {
  it("takes no typing", () => {
    render(
      <ProductTextAreaField
        disabled
        id="values"
        label="Valores de Cor"
        onChange={noop}
        value="Azul"
      />
    );
    expect(
      screen.getByLabelText<HTMLTextAreaElement>("Valores de Cor").disabled
    ).toBe(true);
  });
});

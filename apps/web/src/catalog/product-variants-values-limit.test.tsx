// @vitest-environment happy-dom
import { type ProductReadModel, polarisContract } from "@polaris/contracts";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { ProductVariantConfigurationForm } from "./product-variants-form";
import {
  optionValuesError,
  productOptionValues,
  validateVariantDrafts,
} from "./product-variants-model";

const configureVariants = vi.hoisted(() => vi.fn());

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    billing: { readPlan: vi.fn() },
    product: { configureVariants },
  },
}));

const over = (count: string) =>
  `Use até 50 valores por opção. Agora são ${count}.`;

const LIMIT_TEXT = /valores por opção/;
const ADD_ALL = /^Adicionar todas as combinações/;

const NO_CHANGE_AFTER_SAVE =
  "Depois de salvar, não dá para incluir, trocar nem remover combinações. SKU e preço podem mudar.";
const values = (count: number) =>
  Array.from({ length: count }, (_, index) => `Modelo ${index + 1}`);
const lines = (count: number) => values(count).join("\n");

afterEach(() => {
  cleanup();
  configureVariants.mockReset();
});

describe("limite de 50 valores por opção", () => {
  it("aceita 50 valores com linhas em branco no meio e no fim, e não o 51º", () => {
    const withBlanks = `\n${values(25).join("\n")}\n  \n\n${values(50)
      .slice(25)
      .join("\r\n")}\n \n`;
    expect(optionValuesError(lines(50))).toBeNull();
    expect(optionValuesError(withBlanks)).toBeNull();
    expect(optionValuesError(`${withBlanks}Mais um`)).toBe(over("51"));
  });

  it("diz a conta do momento quando passa", () => {
    expect(optionValuesError(lines(51))).toBe(over("51"));
    expect(optionValuesError(`${lines(50)}\n\n\nMais um`)).toBe(over("51"));
    expect(optionValuesError(lines(1200))).toBe(over("1.200"));
  });

  it("o erro de mais de 80 caracteres vem primeiro, e o do limite depois dele", () => {
    expect(optionValuesError(`${lines(50)}\n${"a".repeat(81)}`)).toBe(
      "Use até 80 caracteres por valor. A linha 51 tem 81."
    );
    expect(optionValuesError(`${lines(50)}\n${"a".repeat(80)}`)).toBe(
      over("51")
    );
  });

  it("o erro do limite vem antes do de valor repetido", () => {
    expect(optionValuesError(`${lines(50)}\nmodelo 1`)).toBe(over("51"));
  });

  it("trava a adição, a geração e o salvar da opção que passa", () => {
    const validate = (count: number) =>
      validateVariantDrafts(
        ["model"],
        productOptionValues({ color: "", model: lines(count), size: "" }),
        [{ values: { model: "Modelo 1" } }]
      );

    expect(validate(50)).toMatchObject({
      addBlocker: null,
      canGenerate: true,
      canSubmit: true,
      invalidOptions: [],
      saveBlocker: null,
    });
    expect(validate(51)).toMatchObject({
      addBlocker: "invalid_values",
      canGenerate: false,
      canSubmit: false,
      invalidOptions: ["model"],
      saveBlocker: "invalid_values",
    });
  });

  it("é o mesmo limite que o pedido de salvar aceita", () => {
    const schema =
      polarisContract.product.configureVariants["~orpc"].inputSchema;
    const accepts = (count: number) =>
      schema?.["~standard"].validate({
        expectedVersion: 1,
        id: "00000000-0000-4000-8000-000000000001",
        options: [{ name: "model", values: values(count) }],
        organizationId: "00000000-0000-4000-8000-000000000002",
        variants: [{ values: { model: "Modelo 1" } }],
      });

    expect(accepts(50)).not.toHaveProperty("issues");
    expect(accepts(51)).toHaveProperty("issues");
    expect(optionValuesError(lines(50))).toBeNull();
    expect(optionValuesError(lines(51))).not.toBeNull();
  });
});

const noop = () => undefined;

function show() {
  return render(
    <StaticOrganizationProvider
      billingSelfService={false}
      organization={{ id: "o1", name: "Loja", role: "owner", timezone: "UTC" }}
    >
      <ProductVariantConfigurationForm
        configuration={{
          configured: false,
          options: [],
          productVersion: 1,
          variants: [
            {
              id: "v1",
              isDefault: true,
              listPrice: null,
              position: null,
              sku: null,
              values: [],
            },
          ],
        }}
        draft={{
          selectedOptions: ["model"],
          valueLines: { color: "", model: lines(50), size: "" },
          variants: [{ values: { model: "Modelo 1" } }],
        }}
        onConfigured={noop}
        onConflict={noop}
        onDraftChange={noop}
        onSkuCleared={noop}
        organizationId="o1"
        product={{ id: "p1" } as ProductReadModel}
      />
    </StaticOrganizationProvider>
  );
}

const field = () => screen.getByRole("textbox", { name: "Valores de Modelo" });
const type = (text: string) =>
  fireEvent.change(field(), { target: { value: text } });
const buttons = () => [
  screen.getByRole("button", { name: "Adicionar combinação" }),
  screen.getByRole("button", { name: ADD_ALL }),
  screen.getByRole("button", { name: "Salvar variantes" }),
];
const off = () =>
  buttons().map((button) => button.getAttribute("aria-disabled"));

describe("o campo de valores com mais de 50 linhas", () => {
  it("diz o erro enquanto se cola, desliga os botões e o salvar não faz pedido", () => {
    show();
    expect(off()).toEqual([null, null, null]);

    type(lines(51));

    const error = document.getElementById("product-variant-values-model-error");
    expect(error?.textContent).toBe(over("51"));
    expect(error?.getAttribute("role")).toBe("status");
    expect(field().getAttribute("aria-invalid")).toBe("true");
    expect(off()).toEqual(["true", "true", "true"]);
    const save = screen.getByRole("button", { name: "Salvar variantes" });
    const warning = screen.getByText(NO_CHANGE_AFTER_SAVE);
    expect(save.getAttribute("aria-describedby")).toBe(
      `${error?.id} ${warning.id}`
    );
    fireEvent.click(save);
    expect(configureVariants).not.toHaveBeenCalled();
  });

  it("não mostra erro com 50 linhas e mais linhas em branco, só com o 51º valor", () => {
    show();
    type(`${lines(50)}\n\n   \n\nMais um`);
    expect(screen.getByText(over("51"))).toBeTruthy();

    type(`${lines(50)}\n\n   \n\n`);
    expect(field().getAttribute("aria-invalid")).toBeNull();
    expect(screen.queryByText(LIMIT_TEXT)).toBeNull();
    expect(off()).toEqual([null, null, null]);
  });

  it("apagando até 50 o erro sai e os botões voltam", () => {
    show();
    type(lines(52));
    expect(screen.getByText(over("52"))).toBeTruthy();

    type(lines(50));

    expect(screen.queryByText(LIMIT_TEXT)).toBeNull();
    expect(field().getAttribute("aria-invalid")).toBeNull();
    expect(off()).toEqual([null, null, null]);
  });
});

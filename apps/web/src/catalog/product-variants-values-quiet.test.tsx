// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { ProductVariantConfigurationForm } from "./product-variants-form";
import {
  ADD_NEEDS_VALUES,
  emptyConfigurationDraft,
  visibleOptionValuesError,
} from "./product-variants-model";
const noop = () => undefined;

/**
 * A field of values that has just opened is empty by the look of it, not by a mistake of the person: it says "a value
 * is missing" only after it was left or a save was tried, and always with the sentence under it (never a red border
 * alone). What was typed wrong (repeated, over the limit) says so at once.
 */
const configureVariants = vi.hoisted(() => vi.fn());

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    billing: { readPlan: vi.fn() },
    product: { configureVariants },
  },
}));

const MISSING = "Informe ao menos um valor, um por linha.";
const FIELD = "Valores de Cor";

afterEach(() => {
  cleanup();
  configureVariants.mockReset();
});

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
        draft={emptyConfigurationDraft}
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

const checkColor = () =>
  userEvent.click(screen.getByRole("checkbox", { name: "Cor" }));
const field = () => screen.getByRole("textbox", { name: FIELD });
const saveButton = () =>
  screen.getByRole("button", { name: "Salvar variantes" });

describe("visibleOptionValuesError", () => {
  it("an empty field says nothing until it is revealed, then says it is missing", () => {
    expect(visibleOptionValuesError("", false)).toBeNull();
    expect(visibleOptionValuesError("  \n ", false)).toBeNull();
    expect(visibleOptionValuesError("", true)).toBe(MISSING);
  });

  it("what was typed wrong says so at once, revealed or not", () => {
    expect(visibleOptionValuesError("Azul\nazul", false)).toBe(
      "Remova valores repetidos nesta opção."
    );
    expect(
      visibleOptionValuesError(`Azul\n${"a".repeat(81)}`, false)
    ).toContain("A linha 2 tem 81.");
  });

  it("a field with a good value has no error", () => {
    expect(visibleOptionValuesError("Azul", false)).toBeNull();
    expect(visibleOptionValuesError("Azul", true)).toBeNull();
  });
});

const NO_CHANGE_AFTER_SAVE =
  "Depois de salvar, não dá para incluir, trocar nem remover combinações. SKU e preço podem mudar.";
describe("the field of the values of an option that was just checked", () => {
  it("is born quiet: no red border, no aria-invalid, no error text", async () => {
    show();
    await checkColor();
    expect(field().getAttribute("aria-invalid")).toBeNull();
    expect(screen.queryByText(MISSING)).toBeNull();
    expect(document.querySelector('[data-slot="field-error"]')).toBeNull();
    expect(
      field().closest('[data-slot="field"]')?.getAttribute("data-invalid")
    ).toBe("false");
  });

  it("says it is missing, with the sentence and aria-invalid together, once it is left empty", async () => {
    show();
    await checkColor();
    fireEvent.blur(field());
    expect(screen.getByText(MISSING)).toBeTruthy();
    expect(field().getAttribute("aria-invalid")).toBe("true");
    expect(field().getAttribute("aria-describedby")).toContain(
      "product-variant-values-color-error"
    );
  });

  it("a tried save says it at the field and takes the focus there, sending nothing", async () => {
    show();
    await checkColor();
    fireEvent.click(saveButton());
    expect(screen.getByText(MISSING)).toBeTruthy();
    expect(field().getAttribute("aria-invalid")).toBe("true");
    await waitFor(() => expect(document.activeElement).toBe(field()));
    expect(configureVariants).not.toHaveBeenCalled();
  });

  it("while quiet the save points to the sentence under Adicionar combinação, which is on screen", async () => {
    show();
    await checkColor();
    const ids = (saveButton().getAttribute("aria-describedby") ?? "").split(
      " "
    );
    expect(ids).toHaveLength(2);
    expect(document.getElementById(ids[0] ?? "")?.textContent).toBe(
      ADD_NEEDS_VALUES
    );
    expect(document.getElementById(ids[1] ?? "")?.textContent).toBe(
      NO_CHANGE_AFTER_SAVE
    );
  });

  it("once it says it, the save points to that sentence", async () => {
    show();
    await checkColor();
    fireEvent.blur(field());
    const ids = (saveButton().getAttribute("aria-describedby") ?? "").split(
      " "
    );
    expect(ids).toEqual([
      "product-variant-values-color-error",
      screen.getByText(NO_CHANGE_AFTER_SAVE).id,
    ]);
    expect(document.getElementById(ids[0] ?? "")?.textContent).toBe(MISSING);
  });

  it("repeated values say so while typing, without leaving the field", async () => {
    show();
    await checkColor();
    fireEvent.change(field(), { target: { value: "Azul\nazul" } });
    expect(
      screen.getByText("Remova valores repetidos nesta opção.")
    ).toBeTruthy();
    expect(field().getAttribute("aria-invalid")).toBe("true");
  });

  it("unchecking and checking the option again starts quiet again", async () => {
    show();
    await checkColor();
    fireEvent.blur(field());
    expect(screen.getByText(MISSING)).toBeTruthy();
    await checkColor();
    await checkColor();
    expect(screen.queryByText(MISSING)).toBeNull();
    expect(field().getAttribute("aria-invalid")).toBeNull();
  });
});

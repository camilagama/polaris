// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { ProductVariantConfigurationForm } from "./product-variants-form";
import {
  ALL_COMBINATIONS_PRESENT,
  emptyConfigurationDraft,
  type VariantConfigurationDraft,
  variantErrorMessage,
  variantSkuErrorMessage,
  visibleOptionValuesError,
} from "./product-variants-model";

const configureVariants = vi.hoisted(() => vi.fn());
const setVariantSku = vi.hoisted(() => vi.fn());

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    billing: { readPlan: vi.fn() },
    product: { configureVariants, setVariantSku },
  },
}));

const noop = () => undefined;
const ADD_ALL = /^Adicionar todas as combinações/;
const CLEAR_SKU = /Limpar SKU/;
const serverDown = { code: "INTERNAL_SERVER_ERROR", defined: false };
const SAVE_ERROR = variantErrorMessage(serverDown);
const SAVE = { name: "Salvar variantes" };

const withColor: VariantConfigurationDraft = {
  ...emptyConfigurationDraft,
  selectedOptions: ["color"],
  valueLines: { ...emptyConfigurationDraft.valueLines, color: "Azul\nVerde" },
  variants: [{ values: { color: "Azul" } }],
};

function show(draft: VariantConfigurationDraft, sku: string | null = null) {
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
              sku,
              values: [],
            },
          ],
        }}
        draft={draft}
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

const tick = () =>
  act(
    () =>
      new Promise<void>((resolve) => {
        window.setTimeout(resolve, 0);
      })
  );
const tap = (button: HTMLElement) =>
  act(() => {
    fireEvent.click(button);
    return Promise.resolve();
  });
const row = (number: number) =>
  screen.getByRole("group", { name: `Combinação ${number}` });

async function failSave() {
  configureVariants.mockRejectedValue(serverDown);
  await tap(screen.getByRole("button", SAVE));
  expect(screen.getByText(SAVE_ERROR)).toBeTruthy();
}

afterEach(async () => {
  await tick();
  cleanup();
  configureVariants.mockReset();
  setVariantSku.mockReset();
});

describe("o erro ao salvar sai quando a pessoa muda o que mandou", () => {
  it("ao marcar outra opção", async () => {
    show(withColor);
    await failSave();

    await tap(screen.getByRole("checkbox", { name: "Tamanho" }));

    expect(screen.queryByText(SAVE_ERROR)).toBeNull();
  });

  it("ao digitar nos valores", async () => {
    show(withColor);
    await failSave();

    fireEvent.change(screen.getByRole("textbox", { name: "Valores de Cor" }), {
      target: { value: "Azul\nVerde\nPreta" },
    });

    expect(screen.queryByText(SAVE_ERROR)).toBeNull();
  });

  it("ao trocar o valor de uma combinação", async () => {
    const user = userEvent.setup();
    show(withColor);
    await failSave();

    await user.click(within(row(1)).getByRole("combobox", { name: "Cor" }));
    await user.click(await screen.findByRole("option", { name: "Verde" }));

    expect(screen.queryByText(SAVE_ERROR)).toBeNull();
  });
});

describe("o aviso de que todas as combinações já estão na lista", () => {
  it("sai quando uma combinação é removida", async () => {
    show({
      ...withColor,
      variants: [{ values: { color: "Azul" } }, { values: { color: "Verde" } }],
    });
    await tap(screen.getByRole("button", { name: ADD_ALL }));
    expect(screen.getByText(ALL_COMBINATIONS_PRESENT)).toBeTruthy();

    await tap(screen.getByRole("button", { name: "Remover combinação 2" }));

    expect(screen.queryByText(ALL_COMBINATIONS_PRESENT)).toBeNull();
  });
});

describe("salvar com o SKU da variante padrão preenchido", () => {
  it("não leva o foco aos valores: o que falta é limpar o SKU", async () => {
    const user = userEvent.setup();
    show({ ...emptyConfigurationDraft, selectedOptions: ["color"] }, "ABC-1");
    const save = screen.getByRole("button", SAVE);

    await user.click(save);
    await tick();

    // the tried save did run: the empty field now says what is missing
    expect(
      screen.getByText(visibleOptionValuesError("", true) ?? "")
    ).toBeTruthy();
    expect(document.activeElement).toBe(save);
  });
});

describe("limpar o SKU da variante padrão de novo, depois de uma falha", () => {
  it("o erro anterior sai enquanto a nova tentativa está a caminho", async () => {
    const message = variantSkuErrorMessage(serverDown);
    setVariantSku.mockRejectedValueOnce(serverDown);
    setVariantSku.mockReturnValueOnce(new Promise(noop));
    show(withColor, "ABC-1");
    const clear = screen.getByRole("button", { name: CLEAR_SKU });
    await tap(clear);
    expect(screen.getByText(message)).toBeTruthy();

    await tap(clear);

    expect(setVariantSku).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(message)).toBeNull();
  });
});

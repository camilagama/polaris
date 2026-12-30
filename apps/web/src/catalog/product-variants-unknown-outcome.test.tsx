// @vitest-environment happy-dom
import type {
  ProductReadModel,
  ProductVariantConfigurationReadModel,
} from "@polaris/contracts";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import {
  ACCESS_DENIED_TEXT,
  CHANGE_CUT_BY_SERVER,
  CHANGE_FAULT_UNKNOWN,
} from "../lib/rpc-error";
import { CATALOG_UNAVAILABLE_TEXT } from "./product-errors";
import {
  ProductVariantPriceSection,
  priceErrorMessage,
} from "./product-variant-price-section";
import { ProductVariantSkuSection } from "./product-variant-sku-section";
import {
  emptyConfigurationDraft,
  variantErrorMessage,
  variantSkuErrorMessage,
} from "./product-variants-model";
import { ProductVariantsPanel } from "./product-variants-panel";

const getVariants = vi.hoisted(() => vi.fn());
const configureVariants = vi.hoisted(() => vi.fn());
const setVariantSku = vi.hoisted(() => vi.fn());
const setVariantListPrice = vi.hoisted(() => vi.fn());

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    product: {
      configureVariants,
      getVariants,
      setVariantListPrice,
      setVariantSku,
    },
  },
}));

const noop = () => undefined;
const RELOAD = { name: "Atualizar variantes" };
const SAVE_BUTTON = { name: "Salvar variantes" };
const CLEAR_SKU = { name: /Limpar SKU/ };

const noAnswer = () => new TypeError("Failed to fetch");
const answered = (status: number, code: string, reason?: string) => ({
  code,
  data: reason === undefined ? undefined : { reason },
  defined: false,
  message: code,
  status,
});

const IN_DOUBT: [string, () => unknown][] = [
  ["sem resposta", noAnswer],
  ["500", () => answered(500, "INTERNAL_SERVER_ERROR")],
  ["502", () => answered(502, "BAD_GATEWAY")],
  ["504", () => answered(504, "GATEWAY_TIMEOUT")],
  ["503 ocupado", () => answered(503, "SERVICE_UNAVAILABLE", "server_busy")],
  [
    "503 outro motivo",
    () => answered(503, "SERVICE_UNAVAILABLE", "something_else"),
  ],
];

const DOUBT_BEHAVIOR: [string, () => unknown][] = [
  ...IN_DOUBT,
  [
    "corte da plataforma",
    () => answered(503, "SERVICE_UNAVAILABLE", "platform_cut"),
  ],
];

const NOT_IN_DOUBT: [string, unknown, string][] = [
  [
    "400",
    answered(400, "BAD_REQUEST"),
    "Revise os valores e as combinações informadas.",
  ],
  ["403", answered(403, "FORBIDDEN"), ACCESS_DENIED_TEXT],
  [
    "só o código",
    { code: "INTERNAL_SERVER_ERROR", defined: false },
    "Não foi possível salvar as variantes. Tente novamente.",
  ],
];

describe("o texto da escrita em dúvida", () => {
  it.each(IN_DOUBT)(
    "%s: variantes, SKU e preço dizem que pode ter sido salvo",
    (_name, make) => {
      expect(variantErrorMessage(make())).toBe(CHANGE_FAULT_UNKNOWN);
      expect(variantSkuErrorMessage(make())).toBe(CHANGE_FAULT_UNKNOWN);
      expect(priceErrorMessage(make())).toBe(CHANGE_FAULT_UNKNOWN);
    }
  );

  it("o corte da plataforma mantém a frase dele", () => {
    const cut = answered(503, "SERVICE_UNAVAILABLE", "platform_cut");
    expect(variantErrorMessage(cut)).toBe(CHANGE_CUT_BY_SERVER);
    expect(variantSkuErrorMessage(cut)).toBe(CHANGE_CUT_BY_SERVER);
    expect(priceErrorMessage(cut)).toBe(CHANGE_CUT_BY_SERVER);
  });

  it.each(IN_DOUBT)("%s: a leitura diz a causa que conhece", (name, make) => {
    let expected = "Não foi possível carregar as variantes. Tente novamente.";
    if (name === "sem resposta") {
      expected =
        "Não foi possível carregar as variantes: a conexão falhou. Tente novamente.";
    } else if (name.startsWith("503")) {
      expected = CATALOG_UNAVAILABLE_TEXT;
    }
    expect(variantErrorMessage(make(), "as variantes")).toBe(expected);
  });

  it.each(NOT_IN_DOUBT)("%s: o texto é o de antes", (_name, error, text) => {
    expect(variantErrorMessage(error)).toBe(text);
    expect(priceErrorMessage(error)).not.toBe(CHANGE_FAULT_UNKNOWN);
  });
});

const configurationOf = (
  version: number,
  rows: { listPrice?: string | null; sku?: string | null }[]
): ProductVariantConfigurationReadModel =>
  ({
    configured: true,
    options: [],
    productId: "p1",
    productVersion: version,
    variants: rows.map((row, index) => ({
      id: `v${index + 1}`,
      isDefault: index === 0,
      listPrice: row.listPrice ?? null,
      position: index + 1,
      sku: row.sku ?? null,
      values: [
        { optionName: "color" as const, optionValueName: `Azul${index + 1}` },
      ],
      version: 1,
    })),
  }) as unknown as ProductVariantConfigurationReadModel;

const SECTIONS = [
  {
    button: "Salvar preços",
    Component: ProductVariantPriceSection,
    field: "Preço de tabela · Cor: Azul1",
    message: priceErrorMessage,
    mock: setVariantListPrice,
    name: "preço",
    typed: "49,90",
  },
  {
    button: "Salvar SKUs",
    Component: ProductVariantSkuSection,
    field: "SKU · Cor: Azul1",
    message: variantSkuErrorMessage,
    mock: setVariantSku,
    name: "SKU",
    typed: "AAA",
  },
];

afterEach(() => {
  cleanup();
  getVariants.mockReset();
  configureVariants.mockReset();
  setVariantSku.mockReset();
  setVariantListPrice.mockReset();
});

describe.each(SECTIONS)("$name em dúvida", (section) => {
  it.each(DOUBT_BEHAVIOR)(
    "%s: o aviso oferece Atualizar variantes, o digitado fica e o toque relê uma vez",
    async (_name, make) => {
      section.mock.mockRejectedValueOnce(make());
      const onReload = vi.fn(() => Promise.resolve({ ok: true as const }));
      render(
        <section.Component
          configuration={configurationOf(1, [{}, {}])}
          onReload={onReload}
          onUpdated={noop}
          organizationId="o1"
          productId="p1"
        />
      );
      const field = screen.getByLabelText(section.field) as HTMLInputElement;
      fireEvent.change(field, { target: { value: section.typed } });
      fireEvent.click(screen.getByRole("button", { name: section.button }));

      const reload = await screen.findByRole("button", RELOAD);
      expect(field.value).toBe(section.typed);
      expect(section.mock).toHaveBeenCalledTimes(1);
      expect(onReload).not.toHaveBeenCalled();

      fireEvent.click(reload);
      await waitFor(() => expect(onReload).toHaveBeenCalledTimes(1));
      expect(section.mock).toHaveBeenCalledTimes(1);
    }
  );

  it.each(NOT_IN_DOUBT)(
    "%s: sem botão novo e sem releitura",
    async (_name, error) => {
      section.mock.mockRejectedValueOnce(error);
      const onReload = vi.fn(() => Promise.resolve({ ok: true as const }));
      render(
        <section.Component
          configuration={configurationOf(1, [{}, {}])}
          onReload={onReload}
          onUpdated={noop}
          organizationId="o1"
          productId="p1"
        />
      );
      fireEvent.change(screen.getByLabelText(section.field), {
        target: { value: section.typed },
      });
      fireEvent.click(screen.getByRole("button", { name: section.button }));

      await screen.findByText(section.message(error));
      expect(section.mock).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole("button", RELOAD)).toBeNull();
      expect(onReload).not.toHaveBeenCalled();
    }
  );
});

function unconfigured(
  sku: string | null
): ProductVariantConfigurationReadModel {
  return {
    configured: false,
    options: [],
    productId: "p1",
    productVersion: 1,
    variants: [
      {
        id: "v0",
        isDefault: true,
        listPrice: null,
        position: null,
        sku,
        values: [],
        version: 1,
      },
    ],
  } as unknown as ProductVariantConfigurationReadModel;
}

function configured(): ProductVariantConfigurationReadModel {
  return {
    configured: true,
    options: [],
    productVersion: 2,
    variants: [
      {
        id: "v1",
        isDefault: false,
        listPrice: "50.00",
        sku: "AZ",
        values: [{ optionName: "color", optionValueName: "Azul" }],
        version: 1,
      },
    ],
  } as unknown as ProductVariantConfigurationReadModel;
}

const draft = {
  ...emptyConfigurationDraft,
  selectedOptions: ["color" as const],
  valueLines: { ...emptyConfigurationDraft.valueLines, color: "Azul" },
  variants: [{ values: { color: "Azul" } }],
};

function panel() {
  return (
    <StaticOrganizationProvider
      organization={{ id: "o1", name: "Loja", role: "owner", timezone: "UTC" }}
    >
      <ProductVariantsPanel
        configurationDraft={draft}
        focusVariantId={null}
        onConfigurationDraftChange={noop}
        onProductUpdated={noop}
        organizationId="o1"
        product={{ id: "p1" } as ProductReadModel}
      />
    </StaticOrganizationProvider>
  );
}

const WRITES = [
  {
    button: SAVE_BUTTON,
    call: configureVariants,
    name: "as combinações",
    sku: null,
  },
  { button: CLEAR_SKU, call: setVariantSku, name: "Limpar SKU", sku: "ABC" },
];

describe.each(WRITES)("$name em dúvida", (write) => {
  it.each(DOUBT_BEHAVIOR)(
    "%s: relê as variantes uma vez, e a configuração salva aparece",
    async (_name, make) => {
      getVariants.mockResolvedValueOnce(unconfigured(write.sku));
      render(panel());
      const button = await screen.findByRole("button", SAVE_BUTTON);
      expect(getVariants).toHaveBeenCalledTimes(1);
      getVariants.mockResolvedValueOnce(configured());
      write.call.mockRejectedValueOnce(make());

      fireEvent.click(
        write.sku === null ? button : screen.getByRole("button", write.button)
      );

      await waitFor(() =>
        expect(screen.queryByRole("button", SAVE_BUTTON)).toBeNull()
      );
      expect(getVariants).toHaveBeenCalledTimes(2);
      expect(write.call).toHaveBeenCalledTimes(1);
    }
  );

  it("se a releitura não traz a configuração, o formulário continua com o aviso", async () => {
    getVariants.mockResolvedValueOnce(unconfigured(write.sku));
    render(panel());
    await screen.findByRole("button", SAVE_BUTTON);
    getVariants.mockResolvedValueOnce(unconfigured(write.sku));
    write.call.mockRejectedValueOnce(noAnswer());

    fireEvent.click(screen.getByRole("button", write.button));

    await waitFor(() => expect(getVariants).toHaveBeenCalledTimes(2));
    await act(async () => undefined);
    expect(screen.getByRole("button", SAVE_BUTTON)).toBeTruthy();
    expect(screen.getByText(CHANGE_FAULT_UNKNOWN)).toBeTruthy();
    expect(write.call).toHaveBeenCalledTimes(1);
  });

  it.each(NOT_IN_DOUBT)("%s: não relê", async (_name, error) => {
    getVariants.mockResolvedValueOnce(unconfigured(write.sku));
    render(panel());
    await screen.findByRole("button", SAVE_BUTTON);
    write.call.mockRejectedValueOnce(error);

    fireEvent.click(screen.getByRole("button", write.button));

    const message =
      write.sku === null
        ? variantErrorMessage(error)
        : variantSkuErrorMessage(error);
    await screen.findAllByText(message);
    expect(write.call).toHaveBeenCalledTimes(1);
    expect(getVariants).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(CHANGE_FAULT_UNKNOWN)).toBeNull();
  });
});

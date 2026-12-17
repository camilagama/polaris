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
import { useCallback, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProductVariantPriceSection } from "./product-variant-price-section";
import { ProductVariantSkuSection } from "./product-variant-sku-section";

/**
 * The fields and the button are off while a save is in flight and the browser drops the focus on the body; happy-dom
 * keeps it on a control that went off, so each test lets go of it with blur() during the send, as the browser does.
 */
const setVariantSku = vi.hoisted(() => vi.fn());
const setVariantListPrice = vi.hoisted(() => vi.fn());

vi.mock("../lib/orpc", () => ({
  orpcClient: { product: { setVariantListPrice, setVariantSku } },
}));

const IN_USE = /já está em uso/;
const reloaded = () => Promise.resolve({ ok: true as const });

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

const answer = (configuration: ProductVariantConfigurationReadModel) => ({
  changed: true,
  configuration,
  product: { id: "p1" } as ProductReadModel,
});

const rpcError = (code: string, data?: { reason: string }) => ({
  code,
  data,
  defined: true,
  message: code,
  status: code === "CONFLICT" ? 409 : 500,
});

function Host({
  Component,
  initial,
}: {
  Component:
    | typeof ProductVariantSkuSection
    | typeof ProductVariantPriceSection;
  initial: ProductVariantConfigurationReadModel;
}) {
  const [configuration, setConfiguration] = useState(initial);
  const handleUpdated = useCallback(
    (next: ProductVariantConfigurationReadModel) => setConfiguration(next),
    []
  );
  return (
    <>
      <button type="button">Outro controle</button>
      <Component
        configuration={configuration}
        onReload={reloaded}
        onUpdated={handleUpdated}
        organizationId="o1"
        productId="p1"
      />
    </>
  );
}

interface Kind {
  button: string;
  Component:
    | typeof ProductVariantSkuSection
    | typeof ProductVariantPriceSection;
  field: (n: number) => string;
  mock: typeof setVariantSku;
  name: string;
  title: string;
  typed: string;
}

const KINDS: Kind[] = [
  {
    button: "Salvar SKUs",
    Component: ProductVariantSkuSection,
    field: (n) => `SKU · Cor: Azul${n}`,
    mock: setVariantSku,
    name: "SKU",
    title: "SKU das variantes",
    typed: "AAA",
  },
  {
    button: "Salvar preços",
    Component: ProductVariantPriceSection,
    field: (n) => `Preço de tabela · Cor: Azul${n}`,
    mock: setVariantListPrice,
    name: "Preço",
    title: "Preço de tabela das variantes",
    typed: "49,90",
  },
];

afterEach(() => {
  cleanup();
  setVariantSku.mockReset();
  setVariantListPrice.mockReset();
});

interface Gate {
  finish: () => Promise<void>;
  promise: Promise<unknown>;
}

/**
 * A send that stays in flight until `finish` answers it. happy-dom ignores blur() on a control that is off, so the
 * focus is let go as the request leaves, before the section turns its controls off.
 */
function held(outcome: () => unknown, mock: Kind["mock"]): Gate {
  let release: () => void = () => undefined;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  mock.mockImplementationOnce(async () => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    await promise;
    return outcome();
  });
  return {
    finish: async () => {
      await act(async () => {
        release();
        await promise;
      });
    },
    promise,
  };
}

function expectLost() {
  expect(document.activeElement).toBe(document.body);
}

describe.each(KINDS)(
  "$name das variantes: o foco volta ao controle depois de salvar",
  (kind) => {
    const outcomes = [
      {
        label: "sucesso",
        result: () =>
          answer(configurationOf(2, [{ listPrice: "49,90", sku: "AAA" }, {}])),
      },
      {
        label: "falha comum",
        result: () => {
          throw rpcError("INTERNAL_SERVER_ERROR");
        },
      },
      {
        label: "conflito",
        result: () => {
          throw rpcError("CONFLICT");
        },
      },
    ];

    it.each(outcomes)(
      "salvando pelo botão, o foco termina no botão: $label",
      async ({ result }) => {
        const gate = held(result, kind.mock);
        render(
          <Host
            Component={kind.Component}
            initial={configurationOf(1, [{}, {}])}
          />
        );
        fireEvent.change(screen.getByLabelText(kind.field(1)), {
          target: { value: kind.typed },
        });
        const button = screen.getByRole("button", { name: kind.button });
        button.focus();
        fireEvent.click(button);
        await waitFor(() => expect(button.hasAttribute("disabled")).toBe(true));
        expectLost();
        await gate.finish();
        await waitFor(() =>
          expect(button.hasAttribute("disabled")).toBe(false)
        );
        await waitFor(() => expect(document.activeElement).toBe(button));
      }
    );

    it.each(outcomes)(
      "salvando com Enter num campo, o foco termina nesse campo: $label",
      async ({ result }) => {
        const gate = held(result, kind.mock);
        render(
          <Host
            Component={kind.Component}
            initial={configurationOf(1, [{}, {}])}
          />
        );
        const field = screen.getByLabelText(kind.field(1)) as HTMLInputElement;
        fireEvent.change(field, { target: { value: kind.typed } });
        field.focus();
        fireEvent.submit(field.form as HTMLFormElement);
        await waitFor(() => expect(field.disabled).toBe(true));
        expectLost();
        await gate.finish();
        await waitFor(() => expect(field.disabled).toBe(false));
        await waitFor(() => expect(document.activeElement).toBe(field));
      }
    );

    it("com o foco em outro controle quando a resposta chega, ele fica lá", async () => {
      const gate = held(
        () =>
          answer(configurationOf(2, [{ listPrice: "49,90", sku: "AAA" }, {}])),
        kind.mock
      );
      render(
        <Host
          Component={kind.Component}
          initial={configurationOf(1, [{}, {}])}
        />
      );
      fireEvent.change(screen.getByLabelText(kind.field(1)), {
        target: { value: kind.typed },
      });
      const button = screen.getByRole("button", { name: kind.button });
      button.focus();
      fireEvent.click(button);
      await waitFor(() => expect(button.hasAttribute("disabled")).toBe(true));
      expectLost();
      const other = screen.getByRole("button", { name: "Outro controle" });
      act(() => other.focus());
      await gate.finish();
      await waitFor(() => expect(button.hasAttribute("disabled")).toBe(false));
      expect(document.activeElement).toBe(other);
    });

    it.each(outcomes.filter(({ label }) => label !== "sucesso"))(
      "com o foco em outro controle quando a resposta é $label, ele fica lá",
      async ({ result }) => {
        const gate = held(result, kind.mock);
        render(
          <Host
            Component={kind.Component}
            initial={configurationOf(1, [{}, {}])}
          />
        );
        fireEvent.change(screen.getByLabelText(kind.field(1)), {
          target: { value: kind.typed },
        });
        const button = screen.getByRole("button", { name: kind.button });
        button.focus();
        fireEvent.click(button);
        await waitFor(() => expect(button.hasAttribute("disabled")).toBe(true));
        expectLost();
        const other = screen.getByRole("button", { name: "Outro controle" });
        act(() => other.focus());
        await gate.finish();
        await waitFor(() =>
          expect(button.hasAttribute("disabled")).toBe(false)
        );
        expect(document.activeElement).toBe(other);
        expect(kind.mock).toHaveBeenCalledTimes(1);
      }
    );

    it("se o controle saiu da tela, o foco vai ao título da seção", async () => {
      const gate = held(
        () =>
          answer(configurationOf(2, [{ listPrice: "49,90", sku: "AAA" }, {}])),
        kind.mock
      );
      render(
        <Host
          Component={kind.Component}
          initial={configurationOf(1, [{}, {}])}
        />
      );
      const field = screen.getByLabelText(kind.field(1)) as HTMLInputElement;
      fireEvent.change(field, { target: { value: kind.typed } });
      field.focus();
      fireEvent.submit(field.form as HTMLFormElement);
      await waitFor(() => expect(field.disabled).toBe(true));
      expectLost();
      act(() => field.remove());
      await gate.finish();
      await waitFor(() =>
        expect(document.activeElement).toBe(
          screen.getByRole("heading", { name: kind.title })
        )
      );
    });

    it("salvando pelo botão, se o botão saiu da tela, o foco vai ao título da seção", async () => {
      const gate = held(
        () =>
          answer(configurationOf(2, [{ listPrice: "49,90", sku: "AAA" }, {}])),
        kind.mock
      );
      render(
        <Host
          Component={kind.Component}
          initial={configurationOf(1, [{}, {}])}
        />
      );
      fireEvent.change(screen.getByLabelText(kind.field(1)), {
        target: { value: kind.typed },
      });
      const button = screen.getByRole("button", { name: kind.button });
      button.focus();
      fireEvent.click(button);
      await waitFor(() => expect(button.hasAttribute("disabled")).toBe(true));
      expectLost();
      act(() => button.remove());
      await gate.finish();
      await waitFor(() =>
        expect(document.activeElement).toBe(
          screen.getByRole("heading", { name: kind.title })
        )
      );
    });
  }
);

describe("SKU repetido: o foco termina no campo recusado, não no botão", () => {
  it("na segunda variante", async () => {
    const dropFocus = () => {
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
    };
    setVariantSku
      .mockImplementationOnce(() => {
        dropFocus();
        return Promise.resolve(
          answer(configurationOf(2, [{ sku: "AAA" }, {}]))
        );
      })
      .mockImplementationOnce(() =>
        Promise.reject(rpcError("CONFLICT", { reason: "duplicate_sku" }))
      );
    render(
      <Host
        Component={ProductVariantSkuSection}
        initial={configurationOf(1, [{}, {}])}
      />
    );
    fireEvent.change(screen.getByLabelText("SKU · Cor: Azul1"), {
      target: { value: "AAA" },
    });
    fireEvent.change(screen.getByLabelText("SKU · Cor: Azul2"), {
      target: { value: "AAA" },
    });
    const button = screen.getByRole("button", { name: "Salvar SKUs" });
    button.focus();
    const buttonFocus = vi.spyOn(button, "focus");
    fireEvent.click(button);
    await screen.findByText(IN_USE);
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByLabelText("SKU · Cor: Azul2")
      )
    );
    expect(buttonFocus).not.toHaveBeenCalled();
  });
});

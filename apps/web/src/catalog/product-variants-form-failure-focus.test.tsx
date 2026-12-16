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
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import {
  emptyConfigurationDraft,
  VARIANT_LIMIT_REACHED,
  variantErrorMessage,
  variantSkuErrorMessage,
} from "./product-variants-model";
import { ProductVariantsPanel } from "./product-variants-panel";

const getVariants = vi.hoisted(() => vi.fn());
const configureVariants = vi.hoisted(() => vi.fn());
const setVariantSku = vi.hoisted(() => vi.fn());

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    product: {
      configureVariants,
      getVariants,
      setVariantListPrice: vi.fn(),
      setVariantSku,
    },
  },
}));

const noop = () => undefined;
const conflict = { code: "CONFLICT", data: {}, defined: true, message: "x" };
const serverDown = { code: "INTERNAL_SERVER_ERROR", defined: false };
const SAVE_BUTTON = { name: "Salvar variantes" };
const CLEAR_SKU = { name: /Limpar SKU/ };

function deferred() {
  let reject: (reason: unknown) => void = noop;
  let resolve: (value: unknown) => void = noop;
  const promise = new Promise<unknown>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  promise.catch(noop);
  return { promise, reject, resolve };
}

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

async function show(sku: string | null = null) {
  getVariants.mockResolvedValueOnce(unconfigured(sku));
  const view = render(panel());
  await screen.findByRole("button", SAVE_BUTTON);
  return view;
}

/** The browser drops the focus of a control that turns `disabled` under it; happy-dom keeps it, so the test drops it as the command leaves. */
async function fail(
  button: HTMLElement,
  rejection: unknown,
  call: typeof configureVariants
) {
  const pending = deferred();
  call.mockImplementationOnce(() => {
    button.blur();
    return pending.promise;
  });
  act(() => button.focus());
  fireEvent.click(button);
  await waitFor(() => expect(call).toHaveBeenCalled());
  expect(document.activeElement).toBe(document.body);
  await act(async () => {
    pending.reject(rejection);
    await pending.promise.catch(noop);
  });
}

const alertWith = (text: string) =>
  screen.getByText(text).closest("[role=alert], [role=status]") as HTMLElement;

afterEach(() => {
  cleanup();
  getVariants.mockReset();
  configureVariants.mockReset();
  setVariantSku.mockReset();
});

describe("a falha ao salvar as variantes leva o foco ao aviso", () => {
  it.each([
    ["comum", serverDown],
    ["de conflito", conflict],
  ])("falha %s, e a segunda também", async (_name, rejection) => {
    getVariants.mockResolvedValue(unconfigured(null));
    await show();
    const message = variantErrorMessage(rejection);
    const save = screen.getByRole("button", SAVE_BUTTON);

    await fail(save, rejection, configureVariants);
    await waitFor(() =>
      expect(document.activeElement).toBe(alertWith(message))
    );

    await fail(
      screen.getByRole("button", SAVE_BUTTON),
      rejection,
      configureVariants
    );
    await waitFor(() =>
      expect(document.activeElement).toBe(alertWith(message))
    );
  });
});

const limitReached = {
  code: "CONFLICT",
  data: { reason: "entitlement_limit_reached" },
  defined: true,
  message: "x",
};

describe("a recusa pelo limite do plano ao salvar", () => {
  it("leva o foco ao aviso, e o que foi escolhido continua na tela", async () => {
    getVariants.mockResolvedValue(unconfigured(null));
    await show();
    const values = screen.getByLabelText("Valores de Cor");

    await fail(
      screen.getByRole("button", SAVE_BUTTON),
      limitReached,
      configureVariants
    );

    await waitFor(() =>
      expect(document.activeElement).toBe(alertWith(VARIANT_LIMIT_REACHED))
    );
    expect(screen.getByRole("button", SAVE_BUTTON)).toBeTruthy();
    expect(screen.getByLabelText("Valores de Cor")).toBe(values);
    expect((values as HTMLTextAreaElement).value).toBe("Azul");
  });
});

describe("a falha ao limpar o SKU leva o foco ao aviso", () => {
  it.each([
    ["comum", serverDown],
    ["de conflito", conflict],
  ])("falha %s, e a segunda também", async (_name, rejection) => {
    getVariants.mockResolvedValue(unconfigured("ABC"));
    await show("ABC");
    const message = variantSkuErrorMessage(rejection);

    await fail(screen.getByRole("button", CLEAR_SKU), rejection, setVariantSku);
    await waitFor(() =>
      expect(document.activeElement).toBe(alertWith(message))
    );

    await fail(screen.getByRole("button", CLEAR_SKU), rejection, setVariantSku);
    await waitFor(() =>
      expect(document.activeElement).toBe(alertWith(message))
    );
  });
});

describe("o conflito cuja releitura volta já configurada", () => {
  it.each([
    ["ao salvar", null, SAVE_BUTTON, configureVariants],
    ["ao limpar o SKU", "ABC", CLEAR_SKU, setVariantSku],
  ])(
    "%s: o foco vai ao painel, não ao corpo",
    async (_name, sku, button, call) => {
      getVariants.mockResolvedValueOnce(unconfigured(sku));
      const { container } = render(panel());
      await screen.findByRole("button", SAVE_BUTTON);
      const reread = deferred();
      getVariants.mockReturnValueOnce(reread.promise);

      await fail(screen.getByRole("button", button), conflict, call);
      const notice = alertWith(
        sku === null
          ? variantErrorMessage(conflict)
          : variantSkuErrorMessage(conflict)
      );
      await waitFor(() => expect(document.activeElement).toBe(notice));

      await act(async () => {
        reread.resolve(configured());
        await reread.promise;
      });
      await waitFor(() =>
        expect(screen.queryByRole("button", SAVE_BUTTON)).toBeNull()
      );
      expect(document.activeElement).not.toBe(document.body);
      expect(document.activeElement).toBe(container.firstElementChild);
    }
  );
});

describe("o conflito cuja releitura volta já configurada, com o foco em outro controle", () => {
  it.each([
    ["ao salvar", null, SAVE_BUTTON, configureVariants],
    ["ao limpar o SKU", "ABC", CLEAR_SKU, setVariantSku],
  ])("%s: o foco não se move", async (_name, sku, button, call) => {
    getVariants.mockResolvedValueOnce(unconfigured(sku));
    render(panel());
    await screen.findByRole("button", SAVE_BUTTON);
    const reread = deferred();
    getVariants.mockReturnValueOnce(reread.promise);
    const other = document.createElement("button");
    other.textContent = "Outro controle";
    document.body.append(other);
    onTestFinished(() => other.remove());

    await fail(screen.getByRole("button", button), conflict, call);
    const notice = alertWith(
      sku === null
        ? variantErrorMessage(conflict)
        : variantSkuErrorMessage(conflict)
    );
    await waitFor(() => expect(document.activeElement).toBe(notice));
    act(() => other.focus());

    await act(async () => {
      reread.resolve(configured());
      await reread.promise;
    });
    await waitFor(() =>
      expect(screen.queryByRole("button", SAVE_BUTTON)).toBeNull()
    );
    expect(document.activeElement).toBe(other);
  });
});

describe("o sucesso ao salvar", () => {
  it("leva o foco ao aviso de sucesso, não ao painel", async () => {
    getVariants.mockResolvedValueOnce(unconfigured(null));
    render(panel());
    const save = await screen.findByRole("button", SAVE_BUTTON);
    configureVariants.mockResolvedValueOnce({
      configuration: configured(),
      product: { id: "p1" },
    });
    act(() => save.focus());
    fireEvent.click(save);
    await waitFor(() =>
      expect(document.activeElement).toBe(
        alertWith("Variantes configuradas e salvas.")
      )
    );
  });
});

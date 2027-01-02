// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearFirstSteps } from "../app-shell/first-steps";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { HideValuesButton } from "../ui/hidden-values";
import { writeSaleDraft } from "./sale-draft-storage";
import {
  createBlankSaleForm,
  type ItemDraft,
  NO_PROFILE_CHOICE,
  selectItemProduct,
  selectItemVariant,
  selectPaymentMethod,
  selectProfileChoice,
  updateItem,
} from "./sale-form-model";
import { ItemEditor } from "./sale-item-editor";

const mocks = vi.hoisted(() => ({
  confirm: vi.fn(),
  listBalances: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    inventory: { listBalances: mocks.listBalances },
    paymentProfile: { list: () => Promise.resolve({ profiles: [] }) },
    sale: { confirm: mocks.confirm },
  },
}));
vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => null,
}));
vi.mock("./pending-sales", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./pending-sales")>()),
  usePendingSales: () => [],
}));

const { SalePage } = await import("./sale-page");

const ORG = "0199c2d0-0000-7000-8000-00000000a001";
const ORGANIZATION = {
  id: ORG,
  name: "Loja de teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
} as never;
const PRODUCT_ID = "11111111-1111-4111-8111-111111111111";
const VARIANT_ID = "22222222-2222-4222-8222-222222222222";
const NOW = new Date("2026-11-03T15:00:00.000Z");
const WARNING = /Preço abaixo do custo médio/;
const NEGOTIATION = /abaixo da tabela, por unidade/;

const item: ItemDraft = {
  chargedUnitPrice: "19,99",
  draftId: "d1",
  label: "Camiseta · Azul",
  listedUnitPrice: "30,00",
  productId: PRODUCT_ID,
  quantity: "1",
  variantId: VARIANT_ID,
};

const noop = () => undefined;

function editor({
  charged = item.chargedUnitPrice,
  offline = false,
}: {
  charged?: string;
  offline?: boolean;
} = {}) {
  return (
    <ItemEditor
      canAdjustStock={false}
      canRemove={false}
      errors={{}}
      index={0}
      item={{ ...item, chargedUnitPrice: charged }}
      localSearch={
        offline
          ? () => Promise.resolve({ entries: [], more: false })
          : undefined
      }
      onChange={noop}
      onPick={noop}
      onRemove={noop}
      organizationId={ORG}
      priceHint={null}
      stock={{
        [VARIANT_ID]: {
          status: "ready",
          value: {
            movingAverageCost: "20.000000",
            quantity: 5,
            variantId: VARIANT_ID,
            version: 1,
          },
        },
      }}
      stockWarning={undefined}
      summaryLine={undefined}
    />
  );
}

/** The warning is the status line that says it; the stock of the variant is a status line of its own. */
const warningLine = () =>
  screen
    .queryAllByRole("status")
    .find((line) => WARNING.test(line.textContent ?? ""));

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  window.localStorage.clear();
  window.sessionStorage.clear();
  clearFirstSteps();
  mocks.confirm.mockReset();
  mocks.listBalances.mockReset();
});

afterEach(() => {
  // the choice also lives in the page's memory, and only a mounted reader takes it from the storage again
  act(() => {
    window.localStorage.clear();
    window.dispatchEvent(new StorageEvent("storage", { key: null }));
  });
  cleanup();
  vi.useRealTimers();
});

describe("o aviso de preço abaixo do custo na linha do item", () => {
  it("aparece com ícone e cor de atenção, logo abaixo dos dois preços", () => {
    render(editor());
    const line = warningLine();
    expect(line?.textContent).toBe("Preço abaixo do custo médio (R$ 20,00).");
    expect(line?.className).toContain("text-warning");
    expect(line?.querySelector("svg")).not.toBeNull();
    const listed = screen.getByLabelText("Preço de tabela (un.)");
    const prices = line?.previousElementSibling;
    expect(prices?.contains(listed)).toBe(true);
  });

  it("não aparece com o cobrado igual ao custo", () => {
    render(editor({ charged: "20,00" }));
    expect(warningLine()).toBeUndefined();
  });

  it("não aparece sem conexão", () => {
    render(editor({ offline: true }));
    expect(warningLine()).toBeUndefined();
  });

  it("não mostra o custo com os valores escondidos", () => {
    render(
      <>
        <HideValuesButton />
        {editor()}
      </>
    );
    fireEvent.click(screen.getByRole("button", { name: "Esconder valores" }));
    const line = warningLine();
    expect(line?.textContent).toContain("Preço abaixo do custo médio (");
    expect(line?.textContent).toContain("valor escondido");
    expect(line?.textContent).not.toContain("20,00");
  });
});

function seedDraft() {
  let form = createBlankSaleForm(() => "d1");
  form = selectItemProduct(form, "d1", PRODUCT_ID);
  form = selectItemVariant(form, "d1", VARIANT_ID, item.label);
  form = updateItem(form, "d1", {
    chargedUnitPrice: "30,00",
    listedUnitPrice: "30,00",
    quantity: "1",
  });
  form = selectPaymentMethod(form, "pix");
  form = selectProfileChoice(form, NO_PROFILE_CHOICE, []);
  writeSaleDraft(window.sessionStorage, ORG, {
    form,
    startedAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
  });
}

describe("Vender com o preço abaixo do custo", () => {
  it("digitar o preço mostra o aviso sem tirar o foco, e um toque em Confirmar envia", async () => {
    mocks.listBalances.mockResolvedValue({
      entries: [
        {
          isDefaultVariant: false,
          listPrice: "30.00",
          movingAverageCost: "20.000000",
          productId: PRODUCT_ID,
          productName: "Camiseta",
          productStatus: "active",
          quantity: 5,
          sku: null,
          updatedAt: null,
          values: [{ optionName: "cor", optionValueName: "Azul" }],
          variantId: VARIANT_ID,
          version: 1,
        },
      ],
      more: false,
    });
    mocks.confirm.mockReturnValue(new Promise(() => undefined));
    seedDraft();
    render(
      <StaticOrganizationProvider organization={ORGANIZATION}>
        <SalePage />
      </StaticOrganizationProvider>
    );
    await screen.findByText("Saldo 5");
    const charged = screen.getByLabelText("Preço cobrado (un.)");
    expect(warningLine()).toBeUndefined();

    charged.focus();
    fireEvent.change(charged, { target: { value: "5,90" } });

    expect(warningLine()?.textContent).toBe(
      "Preço abaixo do custo médio (R$ 20,00)."
    );
    expect(screen.getByText(NEGOTIATION)).toBeTruthy();
    expect(document.activeElement).toBe(charged);

    const [confirm] = screen.getAllByRole("button", {
      name: "Confirmar venda",
    });
    expect(confirm?.getAttribute("aria-disabled")).not.toBe("true");
    await act(async () => {
      fireEvent.click(confirm as HTMLElement);
      await Promise.resolve();
    });

    await waitFor(() => expect(mocks.confirm).toHaveBeenCalledTimes(1));
    expect(mocks.confirm.mock.calls[0]?.[0]).toMatchObject({
      items: [{ chargedUnitPrice: "5.90" }],
    });
  });
});

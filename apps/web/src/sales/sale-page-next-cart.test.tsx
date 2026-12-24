// @vitest-environment happy-dom
import type { PaymentProfileReadModel } from "@polaris/contracts";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { NO_PROFILE_LABEL } from "../lib/no-profile-text";
import { hasUnsentWork } from "../lib/unsent-work";
import { readPageSwapState, swapHolds } from "../pwa/swap-guard";
import { writeSaleDraft } from "./sale-draft-storage";
import {
  createBlankSaleForm,
  NO_PROFILE_CHOICE,
  type SaleMethod,
  selectItemProduct,
  selectItemVariant,
  selectPaymentMethod,
  selectProfileChoice,
  updateItem,
} from "./sale-form-model";

const mocks = vi.hoisted(() => ({
  confirm: vi.fn(),
  profiles: { current: [] as unknown[] },
  queue: vi.fn(),
  workspace: { current: null as unknown },
}));

const PRODUCT_ID = "11111111-1111-4111-8111-111111111111";
const VARIANT_ID = "22222222-2222-4222-8222-222222222222";
const ENTRY = {
  isDefaultVariant: false,
  listPrice: "59.90",
  movingAverageCost: null,
  productId: PRODUCT_ID,
  productName: "Camiseta",
  productStatus: "active" as const,
  quantity: 9,
  sku: null,
  updatedAt: null,
  values: [{ optionName: "color", optionValueName: "Azul" }],
  variantId: VARIANT_ID,
  version: 1,
};

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    inventory: {
      listBalances: () => Promise.resolve({ entries: [ENTRY], more: false }),
    },
    paymentProfile: {
      list: () => Promise.resolve({ profiles: mocks.profiles.current }),
    },
    sale: { confirm: mocks.confirm },
  },
}));
vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => mocks.workspace.current,
}));
vi.mock("../offline/local-stock-entries", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../offline/local-stock-entries")>()),
  localStockEntries: () => [ENTRY],
  readLocalCatalog: () => Promise.resolve({}),
}));
vi.mock("./pending-sales", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./pending-sales")>()),
  usePendingSales: () => [],
}));
vi.mock("./queue-offline-sale", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./queue-offline-sale")>()),
  queueOfflineSale: mocks.queue,
}));

const { SalePage } = await import("./sale-page");

const ORG = "0199c2d0-0000-7000-8000-00000000a001";
const ORGANIZATION = {
  id: ORG,
  name: "Loja de teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
} as never;
const NOW = new Date("2026-11-03T15:00:00.000Z");
const PICKER = /Produto ou variante/;
const BLUE_OPTION = /Azul/;
const CONFIRM = "Confirmar venda";
const KEEP = "Guardar venda neste aparelho";
const NO_WORK = { pending: 0, rejected: 0, sending: 0 };

const NO_FEE = {
  amount: "0.00",
  fixedAmount: null,
  mode: "not_applicable",
  percentage: null,
} as const;

const PROFILE = {
  archivedAt: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  id: "44444444-4444-4444-8444-444444444444",
  name: "Maquininha Aurora",
  organizationId: ORG,
  rules: [
    {
      anticipationFee: { fixedAmount: null, mode: "none", percentage: null },
      expectedSettlementDays: 30,
      id: "55555555-5555-4555-8555-555555555555",
      installmentPlan: "merchant",
      installments: 3,
      method: "credit_card",
      processingFee: { fixedAmount: null, mode: "none", percentage: null },
    },
  ],
  status: "active",
  updatedAt: "2026-01-01T00:00:00.000Z",
  version: 3,
} as PaymentProfileReadModel;

function confirmed() {
  return {
    adjustments: [],
    items: [
      {
        chargedUnitPrice: "59.90",
        listedUnitPrice: "59.90",
        position: 0,
        productId: PRODUCT_ID,
        productLabel: "Camiseta · Azul",
        quantity: 1,
        unitCost: null,
        variantId: VARIANT_ID,
      },
    ],
    payment: {
      amount: "59.90",
      anticipationFee: NO_FEE,
      anticipationRequested: false,
      expectedSettlementDays: null,
      installmentPlan: null,
      installments: null,
      method: "pix",
      paymentProfileId: null,
      paymentProfileName: null,
      paymentProfileRuleId: null,
      paymentProfileVersion: null,
      processingFee: NO_FEE,
    },
    replayed: false,
    sale: {
      commandId: "0199c2d0-0000-7000-8000-0000000000c1",
      confirmedAt: NOW.toISOString(),
      currency: "BRL",
      id: "0199c2d0-0000-7000-8000-0000000000d1",
      occurredAt: NOW.toISOString(),
      occurredOn: "2026-11-03",
      recordedAt: null,
    },
    totals: {
      discountTotal: "0.00",
      freightTotal: "0.00",
      paymentSurchargeTotal: "0.00",
      subtotal: "59.90",
      surchargeTotal: "0.00",
      totalDue: "59.90",
    },
  };
}

const queued = () => ({
  commandId: "0199c2d0-0000-7000-8000-0000000000c2",
  occurredAt: NOW.toISOString(),
  stockWarnings: [],
  total: "59.90",
});

function seedDraft(
  method: SaleMethod = "pix",
  profile: PaymentProfileReadModel | null = null
) {
  let form = createBlankSaleForm(() => "d1");
  form = selectItemProduct(form, "d1", PRODUCT_ID);
  form = selectItemVariant(form, "d1", VARIANT_ID, "Camiseta · Azul");
  form = updateItem(form, "d1", {
    chargedUnitPrice: "59,90",
    listedUnitPrice: "59,90",
    quantity: "1",
  });
  form = selectPaymentMethod(form, method);
  if (method === "credit_card") {
    form = {
      ...form,
      payment: {
        ...form.payment,
        installmentPlan: "merchant",
        installments: "3",
      },
    };
  }
  form = selectProfileChoice(
    form,
    profile?.id ?? NO_PROFILE_CHOICE,
    profile ? [profile] : []
  );
  writeSaleDraft(window.sessionStorage, ORG, {
    form,
    startedAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
  });
}

async function mount() {
  render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <SalePage />
    </StaticOrganizationProvider>
  );
  await screen.findByRole("radiogroup", { name: "Método de pagamento" });
  await act(async () => {
    await Promise.resolve();
  });
}

const person = () =>
  userEvent.setup({ advanceTimers: vi.advanceTimersByTime.bind(vi) });

async function confirmSale(label = CONFIRM) {
  const [button] = screen.getAllByRole("button", { name: label });
  if (!button) {
    throw new Error(`sem o botão ${label}`);
  }
  await person().click(button);
}

/** The next cart is built by taps alone, so no typed field can be what holds the page. */
async function pickItem() {
  await person().click(await screen.findByRole("combobox", { name: PICKER }));
  await person().click(
    await screen.findByRole("option", { name: BLUE_OPTION })
  );
  await screen.findByText("Venda em andamento");
}

const sellOnline = async () => {
  await confirmSale();
  await screen.findByRole("combobox", { name: PICKER });
  expect(mocks.confirm).toHaveBeenCalledTimes(1);
};

const offlineWorkspace = () => {
  const stores = { organizationId: ORG, outbox: {}, writer: {} };
  return {
    dataVersion: 1,
    online: false,
    runtime: {
      context: () => stores,
      localDataChanged: () => undefined,
      refreshCounts: () => Promise.resolve(),
      syncNow: () => Promise.resolve(),
    },
    stores,
  };
};

async function keepOnDevice() {
  mocks.workspace.current = offlineWorkspace();
  mocks.queue.mockResolvedValue(queued());
  seedDraft();
  await mount();
  await confirmSale(KEEP);
  await screen.findByRole("combobox", { name: PICKER });
  expect(mocks.queue).toHaveBeenCalledTimes(1);
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  window.localStorage.clear();
  window.sessionStorage.clear();
  mocks.confirm.mockReset();
  mocks.confirm.mockResolvedValue(confirmed());
  mocks.queue.mockReset();
  mocks.profiles.current = [];
  mocks.workspace.current = null;
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Vender: o carrinho da venda seguinte", () => {
  it("depois de uma venda confirmada, o carrinho novo é trabalho não enviado", async () => {
    seedDraft();
    await mount();
    await sellOnline();

    await pickItem();

    expect(hasUnsentWork()).toBe(true);
  });

  it("depois de uma venda guardada sem conexão, o carrinho novo é trabalho não enviado", async () => {
    await keepOnDevice();

    await pickItem();

    expect(hasUnsentWork()).toBe(true);
  });

  it("um toque em outro método já conta, sem item escolhido", async () => {
    seedDraft();
    await mount();
    await sellOnline();

    await person().click(screen.getByRole("radio", { name: "Dinheiro" }));

    expect(hasUnsentWork()).toBe(true);
  });

  it.each([
    { method: "pix", name: "Pix", profile: null },
    { method: "credit_card", name: "Crédito", profile: null },
    { method: "credit_card", name: "Crédito", profile: PROFILE },
  ] as const)(
    "logo depois da confirmação, com $name repetido (perfil: $profile.name), não há trabalho",
    async ({ method, name, profile }) => {
      mocks.profiles.current = profile ? [profile] : [];
      seedDraft(method, profile);
      await mount();

      await sellOnline();

      expect(screen.getByRole("radio", { checked: true, name })).toBeTruthy();
      expect(
        screen.getByRole("combobox", { name: "Forma de receber" }).textContent
      ).toContain(profile?.name ?? NO_PROFILE_LABEL);
      expect(hasUnsentWork()).toBe(false);
    }
  );

  it("logo depois de guardar sem conexão, não há trabalho", async () => {
    await keepOnDevice();

    expect(
      screen.getByRole("radio", { checked: true, name: "Pix" })
    ).toBeTruthy();
    expect(hasUnsentWork()).toBe(false);
  });

  it("a troca de versão espera o carrinho montado depois da venda", async () => {
    seedDraft();
    await mount();
    await sellOnline();
    expect(swapHolds(readPageSwapState(NO_WORK))).toEqual([]);

    await pickItem();

    expect(swapHolds(readPageSwapState(NO_WORK))).toEqual(["screen"]);
  });

  it.each([
    {
      answer: () => new Promise(() => undefined),
      sign: "Confirmando venda…",
      state: "em voo",
    },
    {
      answer: () => Promise.reject(new TypeError("Failed to fetch")),
      sign: "Tentar novamente",
      state: "sem resposta certa",
    },
  ])("a venda $state segue contando", async ({ answer, sign }) => {
    mocks.confirm.mockImplementation(answer);
    seedDraft();
    await mount();

    await confirmSale();

    expect(
      (await screen.findAllByRole("button", { name: sign })).length
    ).toBeGreaterThan(0);
    expect(mocks.confirm).toHaveBeenCalledTimes(1);
    expect(hasUnsentWork()).toBe(true);
  });
});

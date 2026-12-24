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
import { clearFirstSteps, rememberFirstSteps } from "../app-shell/first-steps";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { writeSaleDraft } from "./sale-draft-storage";
import {
  createBlankSaleForm,
  NO_PROFILE_CHOICE,
  selectItemProduct,
  selectItemVariant,
  selectPaymentMethod,
  selectProfileChoice,
  updateItem,
} from "./sale-form-model";

const mocks = vi.hoisted(() => ({
  confirm: vi.fn(),
  listBalances: vi.fn(),
  queue: vi.fn(),
  workspace: { current: null as unknown },
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    inventory: { listBalances: mocks.listBalances },
    paymentProfile: { list: () => Promise.resolve({ profiles: [] }) },
    sale: { confirm: mocks.confirm },
  },
}));
vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => mocks.workspace.current,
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
const PRODUCT_ID = "11111111-1111-4111-8111-111111111111";
const VARIANT_ID = "22222222-2222-4222-8222-222222222222";
const NOW = new Date("2026-11-03T15:00:00.000Z");
const YESTERDAY = new Date("2026-11-02T15:00:00.000Z");
const MINUTES_45 = 45 * 60 * 1000;
const REPRICED = /preço de tabela atualizado para/;
const CONFIRM = "Confirmar venda";
const RETRY = "Tentar novamente";
const KEEP = "Guardar esta venda neste aparelho";
const FIRST_SALE = /1ª venda registrada/;
const NEW_DAY = /Esta venda começou ontem/;
const NOT_KEPT = /Não foi possível guardar a venda neste aparelho\./;
const REQUIRED = '[data-sale-form] [aria-invalid="true"]';

function entry(listPrice = "59.90") {
  return {
    isDefaultVariant: false,
    listPrice,
    movingAverageCost: null,
    productId: PRODUCT_ID,
    productName: "Camiseta",
    productStatus: "active",
    quantity: 9,
    sku: null,
    updatedAt: null,
    values: [{ optionName: "color", optionValueName: "Azul" }],
    variantId: VARIANT_ID,
    version: 1,
  };
}

const NO_FEE = {
  amount: "0.00",
  fixedAmount: null,
  mode: "not_applicable",
  percentage: null,
} as const;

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

const refused = () =>
  Object.assign(new Error("recusada"), { code: "CONFLICT" });
const lost = () => new TypeError("Failed to fetch");

function seedDraft(startedAt = NOW) {
  let form = createBlankSaleForm(() => "d1");
  form = selectItemProduct(form, "d1", PRODUCT_ID);
  form = selectItemVariant(form, "d1", VARIANT_ID, "Camiseta · Azul");
  form = updateItem(form, "d1", {
    chargedUnitPrice: "59,90",
    listedUnitPrice: "59,90",
    quantity: "1",
  });
  form = selectPaymentMethod(form, "pix");
  form = selectProfileChoice(form, NO_PROFILE_CHOICE, []);
  writeSaleDraft(window.sessionStorage, ORG, {
    form,
    startedAt: startedAt.toISOString(),
    updatedAt: NOW.toISOString(),
  });
}

async function mount() {
  const view = render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <SalePage />
    </StaticOrganizationProvider>
  );
  await screen.findByRole("radiogroup", { name: "Método de pagamento" });
  await act(async () => {
    await Promise.resolve();
  });
  return view;
}

const nextFrame = () =>
  act(
    () =>
      new Promise<void>((resolve) => {
        window.requestAnimationFrame(() => resolve());
      })
  );

async function press(name: string) {
  const [button] = screen.getAllByRole("button", { name });
  if (!button) {
    throw new Error(`sem o botão ${name}`);
  }
  await act(async () => {
    fireEvent.click(button);
    await Promise.resolve();
  });
}

const sentCommand = (call: number) =>
  mocks.confirm.mock.calls[call]?.[0] as {
    commandId: string;
    items: { chargedUnitPrice: string }[];
  };

const charged = () =>
  screen.getByLabelText<HTMLInputElement>("Preço cobrado (un.)");

const onlineWorkspace = () => ({
  dataVersion: 1,
  online: true,
  runtime: {
    context: () => ({ organizationId: ORG, outbox: {}, writer: {} }),
    localDataChanged: () => undefined,
    refreshCounts: () => Promise.resolve(),
    syncNow: () => Promise.resolve(),
  },
  stores: { organizationId: ORG, outbox: {}, writer: {} },
});

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  window.localStorage.clear();
  window.sessionStorage.clear();
  // the steps also live in the page's memory, which outlives the storage
  clearFirstSteps();
  mocks.confirm.mockReset();
  mocks.queue.mockReset();
  mocks.listBalances.mockReset();
  mocks.listBalances.mockResolvedValue({ entries: [entry()], more: false });
  mocks.workspace.current = null;
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Vender: o envio da venda", () => {
  it("depois de uma recusa, tocar em Confirmar de novo envia de novo", async () => {
    mocks.confirm.mockRejectedValue(refused());
    seedDraft();
    await mount();

    await press(CONFIRM);
    await screen.findByRole("alert");
    await press(CONFIRM);

    expect(mocks.confirm).toHaveBeenCalledTimes(2);
  });

  it("dois envios antes de a tela redesenhar fazem um pedido só", async () => {
    mocks.confirm.mockReturnValue(new Promise(() => undefined));
    seedDraft();
    await mount();
    const form = screen.getByRole<HTMLFormElement>("form", {
      name: "Nova venda",
    });

    await act(async () => {
      fireEvent.submit(form);
      fireEvent.submit(form);
      await Promise.resolve();
    });

    expect(mocks.confirm).toHaveBeenCalledTimes(1);
  });

  it("a venda registrada deixa o formulário novo sem campo marcado como errado", async () => {
    mocks.confirm.mockResolvedValue(confirmed());
    seedDraft();
    const view = await mount();

    await press(CONFIRM);
    await waitFor(() => expect(mocks.confirm).toHaveBeenCalledTimes(1));
    await screen.findByRole("combobox", { name: "Produto ou variante" });

    expect(view.container.querySelectorAll(REQUIRED)).toHaveLength(0);
  });

  it("a próxima Nova venda começa com o método da venda registrada", async () => {
    mocks.confirm.mockResolvedValue(confirmed());
    seedDraft();
    const view = await mount();
    await press(CONFIRM);
    await screen.findByRole("combobox", { name: "Produto ou variante" });

    view.unmount();
    window.sessionStorage.clear();
    await mount();

    expect(
      screen.getByRole("radio", { checked: true, name: "Pix" })
    ).toBeTruthy();
  });

  it("a primeira venda da loja é anunciada como a primeira", async () => {
    rememberFirstSteps(ORG, { firstProductId: PRODUCT_ID });
    mocks.confirm.mockResolvedValue(confirmed());
    seedDraft();
    await mount();

    await press(CONFIRM);

    expect(await screen.findByText(FIRST_SALE)).toBeTruthy();
  });

  it("numa loja que já vendeu, a venda não é anunciada como a primeira", async () => {
    rememberFirstSteps(ORG, null);
    mocks.confirm.mockResolvedValue(confirmed());
    seedDraft();
    await mount();

    await press(CONFIRM);
    await screen.findByRole("combobox", { name: "Produto ou variante" });

    expect(screen.queryByText(FIRST_SALE)).toBeNull();
  });
});

describe("Vender: a venda sem resposta do servidor", () => {
  it("recarregada com o envio no ar, a mesma venda volta com o mesmo comando", async () => {
    mocks.confirm.mockReturnValue(new Promise(() => undefined));
    seedDraft();
    const view = await mount();
    await press(CONFIRM);

    view.unmount();
    vi.setSystemTime(NOW.getTime() + 60_000);
    await mount();
    await press(CONFIRM);

    expect(mocks.confirm).toHaveBeenCalledTimes(2);
    expect(sentCommand(1).commandId).toBe(sentCommand(0).commandId);
  });

  it("recarregada 45 minutos depois, com a tabela mudada, o carrinho fica como foi enviado", async () => {
    mocks.confirm.mockRejectedValue(lost());
    seedDraft();
    const view = await mount();
    await press(CONFIRM);
    await screen.findByText("Venda não confirmada");

    view.unmount();
    vi.setSystemTime(NOW.getTime() + MINUTES_45);
    mocks.listBalances.mockResolvedValue({
      entries: [entry("70.00")],
      more: false,
    });
    await mount();

    expect(charged().value).toBe("59,90");
    expect(screen.queryByText(REPRICED)).toBeNull();
    await press(CONFIRM);
    expect(sentCommand(1).commandId).toBe(sentCommand(0).commandId);
    expect(sentCommand(1).items[0]?.chargedUnitPrice).toBe("59.90");
  });

  it("confirmada enquanto o carrinho restaurado ainda era relido, o preço enviado não muda", async () => {
    let answer: (value: unknown) => void = () => undefined;
    mocks.listBalances.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      })
    );
    mocks.confirm.mockReturnValue(new Promise(() => undefined));
    seedDraft();
    await mount();
    await press(CONFIRM);
    expect(mocks.confirm).toHaveBeenCalledTimes(1);

    await act(async () => {
      answer({ entries: [entry("70.00")], more: false });
      await Promise.resolve();
    });

    expect(charged().value).toBe("59,90");
    expect(screen.queryByText(REPRICED)).toBeNull();
  });

  it("travada, o botão de atualizar estoque e perfis fica desligado", async () => {
    mocks.confirm.mockRejectedValue(lost());
    seedDraft();
    await mount();

    await press(CONFIRM);
    await screen.findByText("Venda não confirmada");

    expect(
      screen.getByRole("button", { name: "Atualizar estoque e perfis" })
    ).toHaveProperty("disabled", true);
  });

  it("travada, a tela não promete mais a data de hoje para a venda começada ontem", async () => {
    mocks.confirm.mockRejectedValue(lost());
    seedDraft(YESTERDAY);
    await mount();
    expect(screen.getByText(NEW_DAY)).toBeTruthy();

    await press(CONFIRM);
    await screen.findByText("Venda não confirmada");

    expect(screen.queryByText(NEW_DAY)).toBeNull();
  });

  it("se o aparelho não consegue guardar, diz o motivo e a venda segue travada", async () => {
    mocks.workspace.current = onlineWorkspace();
    mocks.confirm.mockRejectedValue(lost());
    mocks.queue.mockRejectedValue(new Error("sem espaço"));
    seedDraft();
    await mount();
    await press(CONFIRM);

    await press(KEEP);

    expect(await screen.findByText(NOT_KEPT)).toBeTruthy();
    expect(screen.getAllByRole("button", { name: RETRY })).not.toHaveLength(0);
  });

  it("guardada no aparelho, o foco vai ao cartão das guardadas", async () => {
    mocks.workspace.current = onlineWorkspace();
    mocks.confirm.mockRejectedValue(lost());
    mocks.queue.mockImplementation(
      (input: { request: { commandId: string } }) =>
        Promise.resolve({
          commandId: input.request.commandId,
          stockWarnings: [],
          totalDue: "R$ 59,90",
        })
    );
    seedDraft();
    await mount();
    await press(CONFIRM);

    await press(KEEP);
    await screen.findByText("Venda guardada neste aparelho.");
    await nextFrame();

    const card = screen.getByRole("region", {
      name: "Guardadas neste aparelho",
    });
    expect(document.activeElement).toBe(card);
    // happy-dom focuses any element; a browser only takes the focus to a block with a tabindex
    expect(card.getAttribute("tabindex")).toBe("-1");
  });

  it("depois de uma venda guardada no aparelho, a próxima confirmada não é anunciada como a primeira", async () => {
    rememberFirstSteps(ORG, { firstProductId: PRODUCT_ID });
    mocks.workspace.current = onlineWorkspace();
    mocks.confirm.mockRejectedValueOnce(lost());
    mocks.confirm.mockResolvedValue(confirmed());
    mocks.queue.mockImplementation(
      (input: { request: { commandId: string } }) =>
        Promise.resolve({
          commandId: input.request.commandId,
          stockWarnings: [],
          totalDue: "R$ 59,90",
        })
    );
    seedDraft();
    const view = await mount();
    await press(CONFIRM);
    await press(KEEP);
    await screen.findByText("Venda guardada neste aparelho.");

    view.unmount();
    seedDraft();
    await mount();
    await press(CONFIRM);
    await waitFor(() => expect(mocks.confirm).toHaveBeenCalledTimes(2));
    await screen.findByRole("combobox", { name: "Produto ou variante" });

    expect(screen.queryByText(FIRST_SALE)).toBeNull();
  });
});

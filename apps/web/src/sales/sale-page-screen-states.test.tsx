// @vitest-environment happy-dom
import type { PaymentProfileReadModel } from "@polaris/contracts";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { NO_PROFILE_LABEL } from "../lib/no-profile-text";
import { KEPT_PRICE_NOTICE } from "./last-prices-model";
import { writeSaleDraft } from "./sale-draft-storage";
import {
  createBlankSaleForm,
  NO_PROFILE_CHOICE,
  selectItemProduct,
  selectItemVariant,
  selectPaymentMethod,
  selectProfileChoice,
  selectSecondPaymentMethod,
  selectSecondProfileChoice,
  startSplit,
  updateItem,
} from "./sale-form-model";

const mocks = vi.hoisted(() => ({
  confirm: vi.fn(),
  listBalances: vi.fn(),
  profiles: { current: [] as unknown[] },
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    inventory: { listBalances: mocks.listBalances },
    paymentProfile: {
      list: () => Promise.resolve({ profiles: mocks.profiles.current }),
    },
    sale: { confirm: mocks.confirm },
  },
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
const BLUE = "22222222-2222-4222-8222-222222222222";
const RED = "33333333-3333-4333-8333-333333333333";
const NOW = new Date("2026-11-03T15:00:00.000Z");
const HOURS = 60 * 60 * 1000;
const REPRICED = /preço de tabela atualizado para/;
const PICKER = /Produto ou variante/;
const BLUE_OPTION = /Azul/;
const RED_OPTION = /Vermelha/;
const SWAP = /Trocar variante de/;

function entry(variantId: string, color: string, listPrice: string) {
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
    values: [{ optionName: "color", optionValueName: color }],
    variantId,
    version: 1,
  };
}

const ENTRIES = [entry(BLUE, "Azul", "59.90"), entry(RED, "Vermelha", "80.00")];

const NO_FEE = { fixedAmount: null, mode: "none", percentage: null } as const;

const PROFILE = {
  archivedAt: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  id: "44444444-4444-4444-8444-444444444444",
  name: "Maquininha Aurora",
  organizationId: ORG,
  rules: [
    {
      anticipationFee: NO_FEE,
      expectedSettlementDays: 30,
      id: "55555555-5555-4555-8555-555555555555",
      installmentPlan: "merchant",
      installments: 3,
      method: "credit_card",
      processingFee: NO_FEE,
    },
  ],
  status: "active",
  updatedAt: "2026-01-01T00:00:00.000Z",
  version: 3,
} as PaymentProfileReadModel;

function seedDraft(
  listPrice = "59,90",
  method?: "pix",
  split?: "split",
  at = NOW
) {
  let form = createBlankSaleForm(() => "d1");
  form = selectItemProduct(form, "d1", PRODUCT_ID);
  form = selectItemVariant(form, "d1", BLUE, "Camiseta · Azul");
  form = updateItem(form, "d1", {
    chargedUnitPrice: listPrice,
    listedUnitPrice: listPrice,
    quantity: "1",
  });
  if (method) {
    form = selectPaymentMethod(form, method);
    form = selectProfileChoice(form, NO_PROFILE_CHOICE, []);
  }
  if (split) {
    form = startSplit(form);
    form = selectSecondPaymentMethod(form, "cash");
    form = selectSecondProfileChoice(form, NO_PROFILE_CHOICE, []);
  }
  writeSaleDraft(window.sessionStorage, ORG, {
    form,
    startedAt: at.toISOString(),
    updatedAt: at.toISOString(),
  });
}

async function mount() {
  const view = render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <SalePage />
    </StaticOrganizationProvider>
  );
  await screen.findByRole("form", { name: "Nova venda" });
  await screen.findByText("Pagamento", { selector: "h2" });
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

const button = (name: string) => screen.getByRole("button", { name });

function confirmButton() {
  const [first] = screen.getAllByRole("button", { name: "Confirmar venda" });
  if (!first) {
    throw new Error("sem o botão Confirmar venda");
  }
  return first;
}

function partAmount(part: 1 | 2, value: string) {
  const field = document.getElementById(`sale-part-${part}-amount`);
  if (!field) {
    throw new Error(`sem o valor da parte ${part}`);
  }
  fireEvent.change(field, { target: { value } });
}

async function click(element: HTMLElement) {
  await act(async () => {
    fireEvent.click(element);
    await Promise.resolve();
  });
}

const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

const charged = () =>
  screen.getByLabelText<HTMLInputElement>("Preço cobrado (un.)");

const user = () =>
  userEvent.setup({ advanceTimers: vi.advanceTimersByTime.bind(vi) });

async function pickVariant(name: RegExp) {
  const person = user();
  await person.click(await screen.findByRole("combobox", { name: PICKER }));
  await person.click(await screen.findByRole("option", { name }));
}

async function swapToRed() {
  await click(screen.getByRole("button", { name: SWAP }));
  await user().click(await screen.findByRole("option", { name: RED_OPTION }));
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  window.localStorage.clear();
  window.sessionStorage.clear();
  mocks.confirm.mockReset();
  mocks.listBalances.mockReset();
  mocks.listBalances.mockResolvedValue({ entries: ENTRIES, more: false });
  mocks.profiles.current = [];
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Vender: o que a tela escolhe e diz", () => {
  it("loja com forma de receber ativa não começa marcada como sem forma de receber", async () => {
    mocks.profiles.current = [PROFILE];
    seedDraft();
    const view = await mount();
    await click(screen.getByRole("radio", { name: "Crédito" }));

    expect(view.container.textContent).toContain(
      "Escolha uma forma de receber"
    );
    expect(view.container.textContent).not.toContain(NO_PROFILE_LABEL);
  });

  it("o preço digitado fica na troca de variante, com o aviso, e o aviso sai quando o preço cobrado é editado", async () => {
    await mount();
    await pickVariant(BLUE_OPTION);
    type("Preço cobrado (un.)", "45,00");

    await swapToRed();

    expect(charged().value).toBe("45,00");
    expect(screen.getByText(KEPT_PRICE_NOTICE)).toBeTruthy();
    type("Preço cobrado (un.)", "46,00");
    expect(screen.queryByText(KEPT_PRICE_NOTICE)).toBeNull();
  });

  it("o carrinho começado ontem e mudado há menos de seis horas ainda volta", async () => {
    // 20:00 in the store: the reload below happens on the next store day, where only a recent change keeps the cart
    const start = new Date("2026-11-03T23:00:00.000Z");
    vi.setSystemTime(start);
    seedDraft("59,90", undefined, undefined, start);
    const first = await mount();
    vi.setSystemTime(start.getTime() + 3 * HOURS);
    type("Preço cobrado (un.)", "45,00");
    first.unmount();

    vi.setSystemTime(start.getTime() + 8 * HOURS);
    await mount();

    expect(charged().value).toBe("45,00");
  });
});

describe("Vender: limpar a venda", () => {
  async function clear() {
    await click(button("Limpar venda"));
    const dialog = await screen.findByRole("dialog");
    await click(within(dialog).getByRole("button", { name: "Limpar venda" }));
  }

  it("tira o aviso de falha da venda que foi limpa", async () => {
    mocks.confirm.mockRejectedValue(
      Object.assign(new Error("recusada"), { code: "CONFLICT" })
    );
    seedDraft("59,90", "pix");
    await mount();
    await click(confirmButton());
    await screen.findByRole("alert");

    await clear();

    // an open dialog hides the page from the role queries: without this the alert would be "gone" for free
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("tira o aviso do carrinho que voltou", async () => {
    seedDraft("40,00");
    await mount();
    expect(await screen.findByText(REPRICED)).toBeTruthy();

    await clear();

    expect(screen.queryByText(REPRICED)).toBeNull();
  });
});

describe("Vender: o foco ao dividir o pagamento", () => {
  it("ao dividir, o foco vai ao valor da primeira parte", async () => {
    seedDraft("59,90", "pix");
    await mount();

    await click(button("Dividir pagamento"));
    await waitFor(() =>
      expect(document.activeElement?.id).toBe("sale-part-1-amount")
    );
  });

  it("confirmar com as partes sem fechar o total leva o foco à linha da diferença", async () => {
    seedDraft("59,90", "pix", "split");
    await mount();
    partAmount(1, "10,00");
    partAmount(2, "10,00");
    await nextFrame();

    await click(confirmButton());

    await waitFor(() =>
      expect(document.activeElement?.id).toBe("sale-split-balance")
    );
    expect(mocks.confirm).not.toHaveBeenCalled();
  });
});

// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { SALE_DRAFT_KEY_PREFIX, writeSaleDraft } from "./sale-draft-storage";
import {
  createBlankSaleForm,
  selectItemProduct,
  selectItemVariant,
  updateItem,
} from "./sale-form-model";

const listBalances = vi.hoisted(() => vi.fn());

vi.mock("../lib/browser-connection", () => ({
  browserConnection: { isOnline: () => true, mayRetryRead: () => true },
}));
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    inventory: {
      listBalances: (input: unknown, options: unknown) =>
        listBalances(input, options),
    },
    paymentProfile: { list: () => Promise.resolve({ profiles: [] }) },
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
const VARIANT_ID = "22222222-2222-4222-8222-222222222222";
const NOW = new Date("2026-11-03T15:00:00.000Z");
const DRAFT_KEY = `${SALE_DRAFT_KEY_PREFIX}${ORG}`;
const LONG_ENOUGH_FOR_THE_RETRIES_MS = 10_000;
const REPRICED = /preço de tabela atualizado para/;

function freshEntry(listPrice: string) {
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

interface PendingCall {
  reject: (reason: unknown) => void;
  resolve: (value: { entries: unknown[]; more: boolean }) => void;
  signal: AbortSignal;
}

/** Every read stays open until the test settles it; an abort rejects it the way a cancelled fetch does. */
function openCalls(): PendingCall[] {
  const calls: PendingCall[] = [];
  listBalances.mockImplementation(
    (_input: unknown, options: { signal: AbortSignal }) =>
      new Promise((resolve, reject) => {
        options.signal.addEventListener("abort", () =>
          reject(new TypeError("Failed to fetch"))
        );
        calls.push({ reject, resolve, signal: options.signal });
      })
  );
  return calls;
}

function seedDraftWithItem() {
  let form = createBlankSaleForm(() => "d1");
  form = selectItemProduct(form, "d1", PRODUCT_ID);
  form = selectItemVariant(form, "d1", VARIANT_ID, "Camiseta · Azul");
  form = updateItem(form, "d1", {
    chargedUnitPrice: "59,90",
    listedUnitPrice: "59,90",
    quantity: "1",
  });
  writeSaleDraft(window.sessionStorage, ORG, {
    form,
    startedAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
  });
}

const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

function mount() {
  return render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <SalePage />
    </StaticOrganizationProvider>
  );
}

beforeEach(() => {
  vi.useFakeTimers({
    now: NOW,
    toFake: [
      "Date",
      "setTimeout",
      "clearTimeout",
      "setInterval",
      "clearInterval",
    ],
  });
  window.localStorage.clear();
  window.sessionStorage.clear();
  listBalances.mockReset();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Vender: a releitura do carrinho restaurado", () => {
  it("com a tela aberta, a resposta atualiza o preço de tabela e avisa", async () => {
    const calls = openCalls();
    seedDraftWithItem();
    mount();
    await advance(0);
    expect(calls).toHaveLength(1);

    await act(async () => {
      calls[0]?.resolve({ entries: [freshEntry("70.00")], more: false });
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(screen.getByText(REPRICED)).toBeTruthy();
  });

  it("quando a pessoa sai da tela durante a leitura, o pedido é cancelado, não é repetido e nada muda", async () => {
    const calls = openCalls();
    seedDraftWithItem();
    const view = mount();
    await advance(0);
    expect(calls).toHaveLength(1);
    const savedDraft = window.sessionStorage.getItem(DRAFT_KEY);
    expect(calls[0]?.signal.aborted).toBe(false);

    view.unmount();
    await advance(LONG_ENOUGH_FOR_THE_RETRIES_MS);

    expect(calls[0]?.signal.aborted).toBe(true);
    expect(listBalances).toHaveBeenCalledTimes(1);
    expect(window.sessionStorage.getItem(DRAFT_KEY)).toBe(savedDraft);
  });
});

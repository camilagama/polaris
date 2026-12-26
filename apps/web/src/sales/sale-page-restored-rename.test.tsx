// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { writeSaleAttempt } from "./sale-attempt-storage";
import { SALE_DRAFT_KEY_PREFIX, writeSaleDraft } from "./sale-draft-storage";
import {
  createBlankSaleForm,
  NO_PROFILE_CHOICE,
  selectItemProduct,
  selectItemVariant,
  selectPaymentMethod,
  selectProfileChoice,
  updateItem,
} from "./sale-form-model";

const { confirm, listBalances } = vi.hoisted(() => ({
  confirm: vi.fn(),
  listBalances: vi.fn(),
}));

vi.mock("../lib/browser-connection", () => ({
  browserConnection: { isOnline: () => true, mayRetryRead: () => true },
}));
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    inventory: { listBalances: () => listBalances() },
    paymentProfile: { list: () => Promise.resolve({ profiles: [] }) },
    sale: { confirm },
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
const STARTED = "2026-11-03T14:00:00.000Z";
const DRAFT_KEY = `${SALE_DRAFT_KEY_PREFIX}${ORG}`;
const OLD_NAME = "Camiseta · Azul";
const NEW_NAME = "Camisa polo · Azul";
const PRICE_FIELD = /Preço cobrado/;
const QUANTITY_FIELD = /Quantidade/;
const ANY_NOTICE = /preço de tabela atualizado|saiu do catálogo|O total mudou/;

function entry(productName: string, listPrice = "59.90") {
  return {
    isDefaultVariant: false,
    listPrice,
    movingAverageCost: null,
    productId: PRODUCT_ID,
    productName,
    productStatus: "active",
    quantity: 9,
    sku: null,
    updatedAt: null,
    values: [{ optionName: "color", optionValueName: "Azul" }],
    variantId: VARIANT_ID,
    version: 1,
  };
}

function seedDraft({ payable = false } = {}) {
  let form = createBlankSaleForm(() => "d1");
  form = selectItemProduct(form, "d1", PRODUCT_ID);
  form = selectItemVariant(form, "d1", VARIANT_ID, OLD_NAME);
  form = updateItem(form, "d1", {
    chargedUnitPrice: "59,90",
    listedUnitPrice: "59,90",
    quantity: "1",
  });
  if (payable) {
    form = selectPaymentMethod(form, "pix");
    form = selectProfileChoice(form, NO_PROFILE_CHOICE, []);
  }
  writeSaleDraft(window.sessionStorage, ORG, {
    form,
    startedAt: STARTED,
    updatedAt: STARTED,
  });
}

/** Mounts the screen with the read of the restored cart held open; `answer` settles it. */
async function mountWithReadOpen() {
  let settle: (value: unknown) => void = () => undefined;
  listBalances.mockImplementation(
    () =>
      new Promise((resolve) => {
        settle = resolve;
      })
  );
  render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <SalePage />
    </StaticOrganizationProvider>
  );
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(listBalances).toHaveBeenCalledTimes(1);
  return (...entries: unknown[]) =>
    act(async () => {
      settle({ entries, more: false });
      await vi.advanceTimersByTimeAsync(0);
    });
}

const savedDraft = () =>
  JSON.parse(window.sessionStorage.getItem(DRAFT_KEY) ?? "null");

const field = (name: RegExp | string) =>
  screen.getByRole("textbox", { name }) as HTMLInputElement;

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
  confirm.mockReset();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("Vender: o nome do produto na venda recuperada", () => {
  it("o produto só renomeado aparece com o nome atual, sem aviso e sem renovar a idade do rascunho", async () => {
    seedDraft();
    const answer = await mountWithReadOpen();
    expect(document.body.textContent).toContain(OLD_NAME);

    await answer(entry("Camisa polo"));

    expect(document.body.textContent).toContain(NEW_NAME);
    expect(document.body.textContent).not.toContain(OLD_NAME);
    expect(document.body.textContent).not.toMatch(ANY_NOTICE);
    expect(savedDraft().form.items[0].label).toBe(NEW_NAME);
    expect(savedDraft().startedAt).toBe(STARTED);
    expect(savedDraft().updatedAt).toBe(STARTED);
  });

  it("sem diferença nenhuma, o rascunho não é gravado de novo", async () => {
    seedDraft();
    const answer = await mountWithReadOpen();
    const writes = vi.spyOn(window.sessionStorage, "setItem");

    await answer(entry("Camiseta"));

    expect(writes.mock.calls.filter(([key]) => key === DRAFT_KEY)).toEqual([]);
    expect(savedDraft().updatedAt).toBe(STARTED);
  });

  it("o que a pessoa digitou durante a leitura fica, e o nome novo entra", async () => {
    seedDraft();
    const answer = await mountWithReadOpen();

    fireEvent.change(field(PRICE_FIELD), { target: { value: "45,00" } });
    fireEvent.change(field(QUANTITY_FIELD), { target: { value: "3" } });
    fireEvent.click(screen.getByRole("radio", { name: "Pix" }));
    const typed = savedDraft().form;
    expect(typed.payment.method).toBe("pix");

    await answer(entry("Camisa polo"));

    expect(savedDraft().form).toEqual({
      ...typed,
      items: [{ ...typed.items[0], label: NEW_NAME }],
    });
    expect(field(PRICE_FIELD).value).toBe("45,00");
    expect(field(QUANTITY_FIELD).value).toBe("3");
  });

  it("com tentativa sem resposta, o carrinho fica como foi enviado", async () => {
    seedDraft();
    writeSaleAttempt(
      window.sessionStorage,
      ORG,
      {
        commandId: "command-1",
        occurredAt: STARTED,
        recordedAt: STARTED,
        signature: "sent",
      },
      true
    );
    const answer = await mountWithReadOpen();
    const sent = savedDraft().form;

    await answer(entry("Camisa polo", "70.00"));

    expect(savedDraft().form).toEqual(sent);
    expect(document.body.textContent).toContain(OLD_NAME);
    expect(document.body.textContent).not.toContain(NEW_NAME);
  });

  it("com a venda em envio, o carrinho fica como foi enviado", async () => {
    confirm.mockImplementation(() => new Promise(() => undefined));
    seedDraft({ payable: true });
    const answer = await mountWithReadOpen();
    const sent = savedDraft().form;

    const [button] = screen.getAllByRole("button", { name: "Confirmar venda" });
    await act(async () => {
      fireEvent.click(button as HTMLElement);
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(confirm).toHaveBeenCalledTimes(1);

    await answer(entry("Camisa polo"));

    expect(savedDraft().form).toEqual(sent);
    expect(document.body.textContent).not.toContain(NEW_NAME);
  });
});

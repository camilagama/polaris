// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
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
import { saleItemSearchId } from "./sale-variant-picker";

const mocks = vi.hoisted(() => ({
  confirm: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    inventory: {
      listBalances: () =>
        Promise.resolve({
          entries: [
            {
              isDefaultVariant: false,
              listPrice: "59.90",
              movingAverageCost: null,
              productId: "11111111-1111-4111-8111-111111111111",
              productName: "Camiseta",
              productStatus: "active",
              quantity: 9,
              sku: null,
              updatedAt: null,
              values: [{ optionName: "color", optionValueName: "Azul" }],
              variantId: "22222222-2222-4222-8222-222222222222",
              version: 1,
            },
          ],
          more: false,
        }),
    },
    paymentProfile: { list: () => Promise.resolve({ profiles: [] }) },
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
const VARIANT_ID = "22222222-2222-4222-8222-222222222222";
const NOW = new Date("2026-11-03T15:00:00.000Z");

const ALREADY_RECORDED = /pode já ter sido registrada/;
const SEARCH_ID = /^sale-item-.+-search$/;
const DISCARD_REQUEST = "Descartar e começar outra venda";

function seedReadySale() {
  let form = createBlankSaleForm(() => "d1");
  form = selectItemProduct(form, "d1", PRODUCT_ID);
  form = selectItemVariant(form, "d1", VARIANT_ID, "Camiseta · Azul");
  form = updateItem(form, "d1", {
    chargedUnitPrice: "49,90",
    listedUnitPrice: "59,90",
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

async function mountLockedSale(afterSubmit?: () => void) {
  const view = render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <SalePage />
    </StaticOrganizationProvider>
  );
  await screen.findByRole("radiogroup", { name: "Método de pagamento" });
  await act(async () => {
    await Promise.resolve();
  });
  const form = view.container.querySelector("form");
  if (!form) {
    throw new Error("a venda não tem formulário");
  }
  const submit = form.querySelector<HTMLButtonElement>('[type="submit"]');
  if (!submit) {
    throw new Error("a venda não tem botão de enviar");
  }
  submit.focus();
  fireEvent.submit(form);
  // The browser releases the focus of a control that turns disabled while the request is in flight; happy-dom keeps it.
  (document.activeElement as HTMLElement | null)?.blur();
  afterSubmit?.();
  await screen.findByText("Venda não confirmada");
  return view;
}

function tap(button: HTMLElement) {
  button.focus();
  fireEvent.click(button);
}

function searchFields(): HTMLInputElement[] {
  return Array.from(
    document.querySelectorAll<HTMLInputElement>('input[id^="sale-item-"]')
  ).filter((field) => SEARCH_ID.test(field.id));
}

// happy-dom keeps the focus on the submit button that turned disabled, so the page body is reached by way of a
// field that is focused and then removed.
function releaseFocusToBody() {
  const field = document.createElement("input");
  document.body.append(field);
  field.focus();
  field.remove();
  expect(document.activeElement).toBe(document.body);
}

function noticeBox(): HTMLElement {
  const box = screen.getByRole("alert").parentElement;
  if (!box) {
    throw new Error("o aviso não tem caixa");
  }
  return box;
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  window.localStorage.clear();
  window.sessionStorage.clear();
  mocks.confirm.mockReset();
  mocks.confirm.mockRejectedValue(new Error("sem resposta"));
  seedReadySale();
});

afterEach(() => {
  vi.useRealTimers();
  cleanup();
  vi.restoreAllMocks();
});

describe("o foco no descarte da venda não confirmada", () => {
  it("a chegada do aviso leva o foco a ele quando estava no botão de enviar", async () => {
    await mountLockedSale();
    await waitFor(() => expect(document.activeElement).toBe(noticeBox()));
  });

  it("a chegada do aviso leva o foco a ele quando o foco estava no corpo da página", async () => {
    await mountLockedSale(releaseFocusToBody);
    await waitFor(() => expect(document.activeElement).toBe(noticeBox()));
  });

  it("Descartar e começar outra venda deixa o foco na caixa do aviso, não no botão destrutivo", async () => {
    await mountLockedSale();
    await waitFor(() => expect(document.activeElement).toBe(noticeBox()));
    tap(screen.getByRole("button", { name: DISCARD_REQUEST }));
    const destructive = await screen.findByRole("button", {
      name: "Descartar venda",
    });
    await waitFor(() => expect(document.activeElement).toBe(noticeBox()));
    expect(document.activeElement).not.toBe(destructive);
    expect(within(noticeBox()).getByText(ALREADY_RECORDED)).toBeTruthy();
  });

  it("Manter venda devolve o foco a Descartar e começar outra venda e a venda segue travada", async () => {
    await mountLockedSale();
    tap(await screen.findByRole("button", { name: DISCARD_REQUEST }));
    tap(await screen.findByRole("button", { name: "Manter venda" }));
    const request = await screen.findByRole("button", {
      name: DISCARD_REQUEST,
    });
    await waitFor(() => expect(document.activeElement).toBe(request));
    expect(screen.getByText("Venda não confirmada")).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Descartar venda" })
    ).toBeNull();
    expect(mocks.confirm).toHaveBeenCalledTimes(1);
    expect(
      window.sessionStorage.getItem(`${SALE_DRAFT_KEY_PREFIX}${ORG}`)
    ).toContain("Camiseta");
  });

  it("Descartar venda leva o foco à busca do primeiro item da venda em branco", async () => {
    await mountLockedSale();
    tap(await screen.findByRole("button", { name: DISCARD_REQUEST }));
    tap(await screen.findByRole("button", { name: "Descartar venda" }));
    await waitFor(() =>
      expect(screen.queryByText("Venda não confirmada")).toBeNull()
    );
    await waitFor(() => {
      const active = document.activeElement as HTMLElement | null;
      expect(active?.id).toMatch(SEARCH_ID);
    });
    const blank = searchFields();
    expect(blank).toHaveLength(1);
    expect(blank[0]?.value).toBe("");
    expect(document.activeElement).toBe(blank[0]);
    expect(blank[0]?.id).not.toBe(saleItemSearchId("d1"));
    expect(blank[0]?.id).toMatch(SEARCH_ID);
  });
});

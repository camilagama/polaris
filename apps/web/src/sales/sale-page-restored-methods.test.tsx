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
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { writePaymentProfileCache } from "../lib/payment-profile-cache";
import { lastPaymentKey } from "./last-payment-model";
import { SALE_DRAFT_KEY_PREFIX, writeSaleDraft } from "./sale-draft-storage";
import {
  createBlankSaleForm,
  NO_PROFILE_CHOICE,
  SALE_METHOD_CARDS,
  selectItemProduct,
  selectItemVariant,
  selectPaymentMethod,
  selectProfileChoice,
  updateItem,
} from "./sale-form-model";

const mocks = vi.hoisted(() => ({
  profiles: { current: [] as unknown[] },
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
    paymentProfile: {
      list: () => Promise.resolve({ profiles: mocks.profiles.current }),
    },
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
const PROFILE_ID = "44444444-4444-4444-8444-444444444444";
const PRODUCT_ID = "11111111-1111-4111-8111-111111111111";
const VARIANT_ID = "22222222-2222-4222-8222-222222222222";
const NOW = new Date("2026-11-03T15:00:00.000Z");
const NO_FEE = { fixedAmount: null, mode: "none", percentage: null } as const;
const NAMES = SALE_METHOD_CARDS.map(([, label]) => label);

function profile(version = 3): PaymentProfileReadModel {
  return {
    archivedAt: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    id: PROFILE_ID,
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
        processingFee: {
          fixedAmount: null,
          mode: "percentage",
          percentage: "2.99",
        },
      },
    ],
    status: "active",
    updatedAt: "2026-01-01T00:00:00.000Z",
    version,
  } as PaymentProfileReadModel;
}

const text = (value: unknown) => JSON.stringify(value);

/** What the device may hold under the keys the sale screen restores from, good and bad. */
const BAD_LAST_PAYMENTS: ReadonlyArray<readonly [string, string]> = [
  ["texto que não é JSON", "{quebrado"],
  ["JSON que não é objeto", text("pix")],
  ["método de outra versão", text({ method: "boleto", profile: null })],
  ["método vazio", text({ method: "", profile: null })],
  ["sem perfil, só o método", text({ method: "credit_card" })],
  [
    "perfil sem versão",
    text({ method: "credit_card", profile: { id: PROFILE_ID } }),
  ],
  [
    "perfil de versão negativa",
    text({ method: "credit_card", profile: { id: PROFILE_ID, version: -1 } }),
  ],
  [
    "perfil com o marcador de Sem perfil",
    text({
      method: "credit_card",
      profile: { id: NO_PROFILE_CHOICE, version: 1 },
    }),
  ],
  ["lista", text([{ method: "pix", profile: null }])],
  ["vazio", ""],
];

const GOOD_LAST_PAYMENTS: ReadonlyArray<readonly [string, string | null]> = [
  ["nada guardado", null],
  [
    "crédito com perfil",
    text({ method: "credit_card", profile: { id: PROFILE_ID, version: 3 } }),
  ],
  [
    "crédito com perfil de versão antiga",
    text({ method: "credit_card", profile: { id: PROFILE_ID, version: 1 } }),
  ],
  ["crédito sem perfil", text({ method: "credit_card", profile: null })],
  ["pix sem perfil", text({ method: "pix", profile: null })],
];

const BAD_PROFILE_CACHES: ReadonlyArray<readonly [string, string | null]> = [
  ["vazio", text([])],
  ["não é lista", text({ profiles: [] })],
  ["texto quebrado", "[{"],
  ["itens de outra forma", text([{ id: PROFILE_ID }, 7, null, "x"])],
  ["perfil arquivado", text([{ ...profile(), status: "archived" }])],
  ["perfil sem regras", text([{ ...profile(), rules: undefined }])],
  ["nada guardado", null],
];

function seedDraftWithItem(method?: "credit_card" | "pix") {
  let form = createBlankSaleForm(() => "d1");
  form = selectItemProduct(form, "d1", PRODUCT_ID);
  form = selectItemVariant(form, "d1", VARIANT_ID, "Camiseta · Azul");
  form = updateItem(form, "d1", {
    chargedUnitPrice: "49,90",
    listedUnitPrice: "59,90",
    quantity: "1",
  });
  if (method) {
    form = selectPaymentMethod(form, method);
    form = selectProfileChoice(form, NO_PROFILE_CHOICE, []);
  }
  writeSaleDraft(window.sessionStorage, ORG, {
    form,
    startedAt: NOW.toISOString(),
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

function expectSixNamedMethods() {
  const group = screen.getByRole("radiogroup", { name: "Método de pagamento" });
  const radios = within(group).getAllByRole("radio");
  expect(radios).toHaveLength(SALE_METHOD_CARDS.length);
  for (const name of NAMES) {
    expect(within(group).getByRole("radio", { name })).toBeTruthy();
    expect(group.textContent).toContain(name);
  }
  for (const radio of radios) {
    expect(radio.id).not.toBe("");
    const label = group.querySelector(`label[for="${radio.id}"]`);
    expect(label?.textContent?.trim()).not.toBe("");
  }
}

function pick(name: string) {
  const group = screen.getByRole("radiogroup", { name: "Método de pagamento" });
  fireEvent.click(within(group).getByRole("radio", { name }));
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  window.localStorage.clear();
  window.sessionStorage.clear();
  mocks.profiles.current = [profile()];
});

afterEach(() => {
  vi.useRealTimers();
  cleanup();
  vi.restoreAllMocks();
});

describe("a venda com estado restaurado do aparelho: os seis métodos existem sempre", () => {
  it.each([...BAD_LAST_PAYMENTS, ...GOOD_LAST_PAYMENTS])(
    "última venda: %s; escolhe Crédito e volta a Pix",
    async (_name, stored) => {
      if (stored !== null) {
        window.localStorage.setItem(lastPaymentKey(ORG), stored);
      }
      await mount();
      expectSixNamedMethods();
      pick("Crédito");
      await screen.findByLabelText("Número de parcelas");
      expectSixNamedMethods();
      pick("Pix");
      expectSixNamedMethods();
    }
  );

  it.each(BAD_LAST_PAYMENTS)(
    "última venda: %s; sai do armazenamento e a venda começa sem método marcado",
    async (_name, stored) => {
      window.localStorage.setItem(lastPaymentKey(ORG), stored);
      await mount();
      expect(window.localStorage.getItem(lastPaymentKey(ORG))).toBeNull();
      const group = screen.getByRole("radiogroup", {
        name: "Método de pagamento",
      });
      expect(within(group).queryAllByRole("radio", { checked: true })).toEqual(
        []
      );
      expectSixNamedMethods();
    }
  );

  it.each(BAD_PROFILE_CACHES)(
    "perfis em cache: %s; escolhe Crédito com o carrinho cheio",
    async (_name, stored) => {
      if (stored !== null) {
        window.localStorage.setItem(
          `polaris.offline.paymentProfiles.${ORG}`,
          stored
        );
      }
      window.localStorage.setItem(
        lastPaymentKey(ORG),
        text({ method: "credit_card", profile: { id: PROFILE_ID, version: 1 } })
      );
      seedDraftWithItem();
      await mount();
      expectSixNamedMethods();
      pick("Crédito");
      expectSixNamedMethods();
    }
  );

  it("item, Crédito, voltar; limpar a venda e recarregar com o estado ruim", async () => {
    writePaymentProfileCache(window.localStorage, ORG, [profile(1)]);
    window.localStorage.setItem(
      lastPaymentKey(ORG),
      text({ method: "credit_card", profile: { id: PROFILE_ID, version: 1 } })
    );
    seedDraftWithItem();
    const first = await mount();
    expectSixNamedMethods();
    pick("Crédito");
    expectSixNamedMethods();
    pick("Pix");
    expectSixNamedMethods();
    pick("Crédito");

    fireEvent.click(screen.getByRole("button", { name: "Limpar venda" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Limpar venda" })
    );
    await waitFor(() => {
      expect(
        window.sessionStorage.getItem(`${SALE_DRAFT_KEY_PREFIX}${ORG}`)
      ).toBeNull();
    });
    expectSixNamedMethods();

    first.unmount();
    await mount();
    expectSixNamedMethods();
    pick("Crédito");
    expectSixNamedMethods();
  });
});

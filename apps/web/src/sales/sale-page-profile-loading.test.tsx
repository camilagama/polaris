// @vitest-environment happy-dom
import type { PaymentProfileReadModel } from "@polaris/contracts";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { lastPaymentKey } from "./last-payment-model";
import { writeSaleDraft } from "./sale-draft-storage";
import {
  createBlankSaleForm,
  selectItemProduct,
  selectItemVariant,
  selectPaymentMethod,
  selectProfileChoice,
  updateItem,
} from "./sale-form-model";

const mocks = vi.hoisted(() => ({
  failProfiles: { current: false },
  releaseProfiles: { current: null as null | ((profiles: unknown[]) => void) },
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
      list: () =>
        mocks.failProfiles.current
          ? Promise.reject(new Error("falha de leitura"))
          : new Promise((resolve) => {
              mocks.releaseProfiles.current = (profiles) =>
                resolve({ profiles });
            }),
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
const NO_FEE = { fixedAmount: null, mode: "none", percentage: null } as const;

const PROFILE = {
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
  version: 3,
} as PaymentProfileReadModel;

const STALE_MESSAGE =
  "A forma de receber escolhida não está na lista de formas de receber ativas. Escolha novamente.";

const READ_FAILED_MESSAGE =
  "Não foi possível ler as formas de receber. Tente novamente ou escolha “Não informar”.";
const FIX_FIELDS = /Corrija \d campos? para confirmar\./;
const NOW = new Date("2026-11-03T15:00:00.000Z");

function seedDraftWithRememberedProfile() {
  let form = createBlankSaleForm(() => "d1");
  form = selectItemProduct(form, "d1", "11111111-1111-4111-8111-111111111111");
  form = selectItemVariant(
    form,
    "d1",
    "22222222-2222-4222-8222-222222222222",
    "Camiseta · Azul"
  );
  form = updateItem(form, "d1", {
    chargedUnitPrice: "49,90",
    listedUnitPrice: "59,90",
    quantity: "1",
  });
  form = selectPaymentMethod(form, "pix");
  form = selectProfileChoice(form, PROFILE_ID, [PROFILE]);
  writeSaleDraft(window.sessionStorage, ORG, {
    form,
    startedAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
  });
}

beforeEach(() => {
  mocks.failProfiles.current = false;
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.localStorage.setItem(
    lastPaymentKey(ORG),
    JSON.stringify({
      method: "credit_card",
      profile: { id: PROFILE_ID, version: 3 },
    })
  );
});

afterEach(() => {
  vi.useRealTimers();
  cleanup();
  vi.restoreAllMocks();
});

describe("a Nova venda de quem já vendeu no crédito, enquanto as formas de receber ainda carregam", () => {
  it("não marca a forma de receber como errada nem mostra o código dela; depois mostra o nome", async () => {
    render(
      <StaticOrganizationProvider organization={ORGANIZATION}>
        <SalePage />
      </StaticOrganizationProvider>
    );
    await screen.findByRole("radiogroup", { name: "Método de pagamento" });

    const field = document.getElementById("sale-profile");
    expect(field).not.toBeNull();
    expect(field?.getAttribute("aria-invalid")).toBeNull();
    expect(screen.queryByText(STALE_MESSAGE)).toBeNull();
    expect(field?.textContent).not.toContain(PROFILE_ID);

    await act(() => {
      mocks.releaseProfiles.current?.([PROFILE]);
      return Promise.resolve();
    });
    await waitFor(() => {
      expect(document.getElementById("sale-profile")?.textContent).toContain(
        "Maquininha Aurora"
      );
    });
    expect(
      document.getElementById("sale-profile")?.getAttribute("aria-invalid")
    ).toBeNull();
    expect(screen.queryByText(STALE_MESSAGE)).toBeNull();
  });
});

describe("a Nova venda com a leitura das formas de receber em erro e uma forma lembrada", () => {
  it("não marca o campo ao abrir; ao confirmar, leva o foco a ele com a frase e o contador", async () => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    mocks.failProfiles.current = true;
    seedDraftWithRememberedProfile();
    render(
      <StaticOrganizationProvider organization={ORGANIZATION}>
        <SalePage />
      </StaticOrganizationProvider>
    );
    await screen.findByRole("radiogroup", { name: "Método de pagamento" });
    await screen.findByRole("button", { name: "Tentar novamente" });

    const field = document.getElementById("sale-profile");
    expect(field).not.toBeNull();
    expect(field?.getAttribute("aria-invalid")).toBeNull();
    expect(screen.queryByText(READ_FAILED_MESSAGE)).toBeNull();
    expect(screen.queryByText(FIX_FIELDS)).toBeNull();

    fireEvent.click(
      screen.getAllByRole("button", {
        name: "Confirmar venda",
      })[0] as HTMLElement
    );

    await waitFor(() => {
      expect(
        document.getElementById("sale-profile")?.getAttribute("aria-invalid")
      ).toBe("true");
    });
    expect(screen.getByText(READ_FAILED_MESSAGE)).toBeTruthy();
    expect(screen.getByText("Corrija 1 campo para confirmar.")).toBeTruthy();
    await waitFor(() => {
      expect(document.activeElement).toBe(
        document.getElementById("sale-profile")
      );
    });
  });
});

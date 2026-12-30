// @vitest-environment happy-dom
import {
  act,
  cleanup,
  configure,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearFirstSteps } from "../app-shell/first-steps";
import { forgetLargeCatalog } from "../home/home-inventory";
import { HomePage } from "../home/home-page";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { calendarDayInTimezone } from "../lib/dates";
import {
  clearPeriodSummaryCaches,
  previousWindowMemory,
} from "../lib/period-summary-cache";
import {
  NOW,
  ORG_A,
  periodSummaryOf,
  server,
} from "../offline/runtime/sent-queue-test-support";
import { writeSaleDraft } from "./sale-draft-storage";
import {
  createBlankSaleForm,
  editSaleDate,
  NO_PROFILE_CHOICE,
  selectItemProduct,
  selectItemVariant,
  selectPaymentMethod,
  selectProfileChoice,
  updateItem,
} from "./sale-form-model";

const calls = vi.hoisted(() => ({
  confirm: vi.fn(),
  invalidate: vi.fn(),
  periodSummary: vi.fn(),
  queue: vi.fn(),
}));
const device = vi.hoisted(() => ({
  copy: false,
  workspace: null as unknown,
}));

vi.mock("../offline/runtime/enabled", () => ({
  get OFFLINE_RUNTIME_ENABLED() {
    return device.copy;
  },
}));
vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => device.workspace,
}));
vi.mock("./pending-sales", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./pending-sales")>()),
  usePendingSales: () => [],
}));
vi.mock("./queue-offline-sale", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./queue-offline-sale")>()),
  queueOfflineSale: calls.queue,
}));
vi.mock("../home/previous-window-copy", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("../home/previous-window-copy")>();
  return {
    ...original,
    invalidatePreviousWindow: calls.invalidate.mockImplementation(
      original.invalidatePreviousWindow
    ),
  };
});
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    goal: { list: () => Promise.resolve({ goals: [] }) },
    inventory: {
      listBalances: () =>
        Promise.resolve({
          entries: [variantEntry()],
          more: false,
          nextCursor: null,
        }),
    },
    paymentProfile: { list: () => Promise.resolve({ profiles: [] }) },
    report: {
      dailySales: () => Promise.reject(new Error("sem série")),
      periodSummary: (input: unknown) => calls.periodSummary(input),
    },
    sale: {
      confirm: calls.confirm,
      list: () => Promise.resolve({ hasMore: false, sales: [{}] }),
    },
    stockSettings: { get: () => Promise.resolve({ lowStockThreshold: 3 }) },
  },
}));
vi.mock("../home/closed-store-line", () => ({
  ClosedStoreLine: () => null,
  ReopenedNotice: () => null,
}));
vi.mock("../home/home-kpi-cards", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../home/home-kpi-cards")>()),
  KpiCards: ({
    figures,
  }: {
    figures: {
      before: { cards: { salesCount: number } };
      month: { cards: { salesCount: number } };
    };
  }) => (
    <p>
      Mês {figures.month.cards.salesCount}, antes{" "}
      {figures.before.cards.salesCount}
    </p>
  ),
}));
vi.mock("../home/home-chart", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../home/home-chart")>()),
  ChartBlock: () => null,
}));
vi.mock("../home/home-figures", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../home/home-figures")>()),
  TopProductsBlock: () => null,
}));
vi.mock("../home/home-goal", () => ({
  GoalBlock: () => null,
  OfflineGoalBlock: () => null,
}));
vi.mock("../home/home-rhythm", () => ({ RhythmBlock: () => null }));
vi.mock("../home/home-period-row", () => ({
  HomePeriodNotes: () => null,
  HomePeriodPicker: () => null,
}));

const { SalePage } = await import("./sale-page");

// the whole pages mount here: on a busy machine the first answer takes more than the default second
configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 30_000 });

const TIMEZONE = "America/Sao_Paulo";
const ORGANIZATION = {
  id: ORG_A,
  name: "Loja de teste",
  role: "owner",
  timezone: TIMEZONE,
} as never;
const PRODUCT_ID = "11111111-1111-4111-8111-111111111111";
const VARIANT_ID = "22222222-2222-4222-8222-222222222222";
/** What is typed in "Data e hora da venda", read by the device's clock (UTC here); empty is now. */
const LAST_MONTH = "2026-09-10T12:00";
/** 23h of the last day of the month before in the store, already the open month on the device. */
const LAST_NIGHT_OF_THE_MONTH = "2026-10-01T02:00";
const TODAY = "";

function variantEntry() {
  return {
    isDefaultVariant: false,
    listPrice: "59.90",
    movingAverageCost: "1.00",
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

/** The server records the sale on the store's day of the instant sent, and answers with it. */
function accept(request: { commandId: string; occurredAt: string }) {
  const occurredOn = calendarDayInTimezone(
    new Date(request.occurredAt),
    TIMEZONE
  );
  server.saleDays.push(occurredOn);
  return Promise.resolve({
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
      commandId: request.commandId,
      confirmedAt: NOW.toISOString(),
      currency: "BRL",
      id: "0199c2d0-0000-7000-8000-0000000000d1",
      occurredAt: request.occurredAt,
      occurredOn,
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
  });
}

/** The server records the sale and the answer is lost on the way. */
const loseTheAnswer = async (request: {
  commandId: string;
  occurredAt: string;
}) => {
  await accept(request);
  throw new TypeError("Failed to fetch");
};

const refuse = () =>
  Promise.reject(
    Object.assign(new Error("recusada"), { code: "BAD_REQUEST", status: 400 })
  );

function seedDraft(typedDate: string) {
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
  form = editSaleDate(form, typedDate);
  writeSaleDraft(window.sessionStorage, ORG_A, {
    form,
    startedAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
  });
}

const beforeReads = () =>
  calls.periodSummary.mock.calls.filter(([input]) => input.from < "2026-10-01")
    .length;

const settled = () =>
  act(() => new Promise<void>((done) => setTimeout(done, 20)));

const shown = (month: number, before: number) =>
  waitFor(() =>
    expect(screen.getByText(`Mês ${month}, antes ${before}`)).toBeTruthy()
  );

function app(page: "home" | "sale") {
  return (
    <StaticOrganizationProvider organization={ORGANIZATION}>
      {page === "home" ? <HomePage /> : <SalePage />}
    </StaticOrganizationProvider>
  );
}

/** The Início read once, which keeps the days before the month for the day. */
async function openHome() {
  const view = render(app("home"));
  await shown(0, 0);
  expect(beforeReads()).toBe(1);
  return {
    goHome: async () => {
      view.rerender(app("home"));
      await settled();
    },
    goSell: async () => {
      view.rerender(app("sale"));
      await screen.findByRole("radiogroup", { name: "Método de pagamento" });
      await settled();
    },
  };
}

async function press(name: string) {
  const [button] = screen.getAllByRole("button", { name });
  if (!button) {
    throw new Error(`sem o botão ${name}`);
  }
  await act(async () => {
    fireEvent.click(button);
    await Promise.resolve();
  });
  await settled();
}

async function sell(typedDate: string) {
  seedDraft(typedDate);
  const view = await openHome();
  await view.goSell();
  await press("Confirmar venda");
  expect(calls.confirm).toHaveBeenCalledTimes(1);
  return view;
}

beforeEach(() => {
  vi.stubEnv("TZ", "UTC");
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  device.copy = false;
  device.workspace = null;
  server.saleDays = [];
  calls.confirm.mockReset().mockImplementation(accept);
  calls.invalidate.mockClear();
  calls.queue.mockReset();
  calls.periodSummary
    .mockReset()
    .mockImplementation((input: { from: string; to: string }) =>
      Promise.resolve(periodSummaryOf(input))
    );
  window.history.replaceState(null, "", "/");
  forgetLargeCatalog();
  window.sessionStorage.clear();
  window.localStorage.clear();
  clearPeriodSummaryCaches(window.localStorage);
  clearFirstSteps();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe.each([
  { kept: "só na memória da página", onDevice: false },
  { kept: "no aparelho", onDevice: true },
])("o Início depois de Nova venda, com a cópia $kept", ({ onDevice }) => {
  /** With the copy on the device, the page was loaded again since the Início read: only the device keeps it. */
  async function sellWithCopy(typedDate: string) {
    device.copy = onDevice;
    seedDraft(typedDate);
    const view = await openHome();
    if (onDevice) {
      previousWindowMemory.clear();
    }
    await view.goSell();
    await press("Confirmar venda");
    expect(calls.confirm).toHaveBeenCalledTimes(1);
    return view;
  }

  it("venda com data do mês passado: relê a janela anterior e a conta", async () => {
    const view = await sellWithCopy(LAST_MONTH);

    await view.goHome();

    await shown(0, 1);
    expect(beforeReads()).toBe(2);
  });

  it("venda de hoje: nenhuma leitura a mais da janela anterior", async () => {
    const view = await sellWithCopy(TODAY);

    await view.goHome();

    await shown(1, 0);
    expect(beforeReads()).toBe(1);
  });

  it("venda sem resposta com data do mês passado: relê a janela anterior", async () => {
    calls.confirm.mockImplementation(loseTheAnswer);
    const view = await sellWithCopy(LAST_MONTH);

    await view.goHome();

    await shown(0, 1);
    expect(beforeReads()).toBe(2);
  });
});

describe("o Início depois de Nova venda que não passa da cópia do dia", () => {
  it("venda sem resposta às 23h do último dia do mês, no fuso da loja, é da janela anterior", async () => {
    calls.confirm.mockImplementation(loseTheAnswer);
    const view = await sell(LAST_NIGHT_OF_THE_MONTH);

    await view.goHome();

    await shown(0, 1);
    expect(beforeReads()).toBe(2);
  });

  it("venda sem resposta de hoje: nenhuma leitura a mais da janela anterior", async () => {
    calls.confirm.mockImplementation(loseTheAnswer);
    const view = await sell(TODAY);

    await view.goHome();

    await shown(1, 0);
    expect(beforeReads()).toBe(1);
  });

  it("recusa certa do servidor não tira a cópia", async () => {
    calls.confirm.mockImplementation(refuse);
    const view = await sell(LAST_MONTH);

    await view.goHome();

    await shown(0, 0);
    expect(beforeReads()).toBe(1);
    expect(calls.invalidate).not.toHaveBeenCalled();
  });

  it("venda guardada no aparelho não tira a cópia daqui: quem tira é o envio da fila", async () => {
    calls.queue.mockImplementation(
      (input: { request: { commandId: string } }) =>
        Promise.resolve({
          commandId: input.request.commandId,
          stockWarnings: [],
          totalDue: "R$ 59,90",
        })
    );
    device.workspace = {
      dataVersion: 1,
      online: false,
      runtime: {
        context: () => ({ organizationId: ORG_A, outbox: {}, writer: {} }),
        localDataChanged: () => undefined,
        refreshCounts: () => Promise.resolve(),
        syncNow: () => Promise.resolve(),
      },
      stores: { organizationId: ORG_A, outbox: {}, writer: {} },
    };
    seedDraft(TODAY);
    render(app("sale"));
    await settled();

    await press("Guardar venda neste aparelho");

    await screen.findByText("Venda guardada neste aparelho.");
    expect(calls.queue).toHaveBeenCalledTimes(1);
    expect(calls.invalidate).not.toHaveBeenCalled();
  });
});

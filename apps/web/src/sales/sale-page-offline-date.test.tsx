// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { announceSaleSettled, writeSaleDraft } from "./sale-draft-storage";
import {
  createBlankSaleForm,
  formWithDroppedDate,
  NO_PROFILE_CHOICE,
  selectItemProduct,
  selectItemVariant,
  selectPaymentMethod,
  selectProfileChoice,
  updateItem,
} from "./sale-form-model";

const mocks = vi.hoisted(() => ({
  confirm: vi.fn(),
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
    paymentProfile: { list: () => Promise.resolve({ profiles: [] }) },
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
const CONFIRM = "Confirmar venda";
const KEEP = "Guardar venda neste aparelho";
const CLEAR = "Limpar venda";
// a typed date is read in the zone of the device, so the instant is built the same way
const TYPED = { day: "02/11/2026", time: "09:15" };
const TYPED_INSTANT = new Date(2026, 10, 2, 9, 15).toISOString();
const OTHER = { day: "02/11/2026", time: "18:40" };

function seedDraft(occurredAtLocal = "") {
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
    form: { ...form, occurredAtLocal },
    startedAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
  });
}

function workspace(online: boolean, context: "ready" | "restarting" = "ready") {
  const stores = { organizationId: ORG, outbox: {}, writer: {} };
  return {
    dataVersion: 1,
    online,
    runtime: {
      context: () => (context === "ready" ? stores : null),
      localDataChanged: () => undefined,
      refreshCounts: () => Promise.resolve(),
      syncNow: () => Promise.resolve(),
    },
    stores,
  };
}

const page = () => (
  <StaticOrganizationProvider organization={ORGANIZATION}>
    <SalePage />
  </StaticOrganizationProvider>
);

async function settle() {
  await act(async () => {
    await Promise.resolve();
  });
}

async function mount() {
  mocks.workspace.current = workspace(true);
  const view = render(page());
  await screen.findByRole("radiogroup", { name: "Método de pagamento" });
  await settle();
  const connect = async (online: boolean, context?: "restarting") => {
    mocks.workspace.current = workspace(online, context);
    view.rerender(page());
    await settle();
  };
  return {
    goOffline: (context?: "restarting") => connect(false, context),
    goOnline: () => connect(true),
  };
}

// by text and label: a role query walks the whole screen and is slow enough to time out on a loaded machine
const click = async (name: string) => {
  const button = screen.getAllByText(name)[0]?.closest("button");
  if (!button) {
    throw new Error(`sem o botão ${name}`);
  }
  fireEvent.click(button);
  await settle();
};

const timeField = () => screen.getByLabelText("Hora") as HTMLInputElement;

/** The day comes with the cart; the time is typed, as the person corrects it. */
function typeTime(time: string) {
  fireEvent.change(timeField(), { target: { value: time } });
}

async function mountWithTypedDate() {
  seedDraft("2026-11-02T08:00");
  const screenControls = await mount();
  typeTime(TYPED.time);
  return screenControls;
}

const expectDate = ({ day, time }: { day: string; time: string }) => {
  expect(screen.getByLabelText(`Dia, ${day}`)).toBeTruthy();
  expect(timeField().value).toBe(time);
};

const expectNoDate = () => {
  // the section of the date starts closed on a cart without one
  const closed = screen.queryByText("Alterar")?.closest("button");
  if (closed) {
    fireEvent.click(closed);
  }
  expect(timeField().value).toBe("");
  expect(screen.queryByText("Usar agora")).toBeNull();
};

// "Usar agora" focuses the day, which loads the calendar chunk: loaded here so no single case pays for it
beforeAll(async () => {
  await import("../ui/calendar");
}, 30_000);

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  window.localStorage.clear();
  window.sessionStorage.clear();
  mocks.confirm.mockReset();
  mocks.confirm.mockRejectedValue(new TypeError("Failed to fetch"));
  mocks.queue.mockReset();
  mocks.queue.mockResolvedValue({
    commandId: "0199c2d0-0000-7000-8000-0000000000c2",
    occurredAt: NOW.toISOString(),
    stockWarnings: [],
    total: "59.90",
  });
  mocks.workspace.current = null;
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Vender: a data digitada e a queda da conexão", () => {
  it("volta para o campo quando a conexão volta, e o envio leva essa data", async () => {
    const { goOffline, goOnline } = await mountWithTypedDate();

    await goOffline();
    expect(
      screen.getByText(
        "Sem conexão. A venda fica com a data e a hora de agora; a data digitada volta se a conexão voltar com esta tela aberta."
      )
    ).toBeTruthy();
    await goOnline();

    expectDate(TYPED);
    await click(CONFIRM);
    expect(mocks.confirm.mock.calls[0]?.[0]).toMatchObject({
      occurredAt: TYPED_INSTANT,
    });
  });

  it("continua depois de a conexão cair e voltar duas vezes", async () => {
    const { goOffline, goOnline } = await mountWithTypedDate();

    await goOffline();
    await goOnline();
    await goOffline();
    await goOnline();

    expectDate(TYPED);
  });

  it("não volta por cima de outra digitada depois: vale a última", async () => {
    const { goOffline, goOnline } = await mountWithTypedDate();
    await goOffline();
    await goOnline();
    typeTime(OTHER.time);

    await goOffline();
    await goOnline();

    expectDate(OTHER);
  });

  it("apagada por quem vende com Usar agora, não volta na queda seguinte", async () => {
    const { goOffline, goOnline } = await mountWithTypedDate();
    await goOffline();
    await goOnline();
    await click("Usar agora");

    await goOffline();
    await goOnline();

    expectNoDate();
  });

  it("guardada a venda sem conexão, ela leva a data de agora e a venda nova não recebe a antiga", async () => {
    const { goOffline, goOnline } = await mountWithTypedDate();
    await goOffline();

    await click(KEEP);
    expect(mocks.queue.mock.calls[0]?.[0].request).toMatchObject({
      occurredAt: NOW.toISOString(),
      recordedAt: NOW.toISOString(),
    });
    await goOnline();

    expectNoDate();
  });

  it("limpa a venda sem conexão, a venda nova não recebe a data antiga", async () => {
    const { goOffline, goOnline } = await mountWithTypedDate();
    await goOffline();

    await click(CLEAR);
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByText(CLEAR, { selector: "button" }));
    await settle();
    await goOnline();

    expectNoDate();
  });

  it("registrada a venda por outra Vender, a venda nova não recebe a data antiga", async () => {
    mocks.queue.mockRejectedValue(new Error("sem espaço"));
    const { goOffline, goOnline } = await mountWithTypedDate();
    await goOffline();
    await click(KEEP);
    const { commandId } = mocks.queue.mock.calls[0]?.[0].request ?? {};

    act(() => announceSaleSettled(ORG, commandId));
    await goOnline();

    expectNoDate();
  });

  it("descartada a venda sem resposta, a venda nova não recebe a data antiga", async () => {
    const { goOffline, goOnline } = await mountWithTypedDate();
    // the device cannot keep it while it restarts, so it goes to the server and the answer is lost
    await goOffline("restarting");
    await click(KEEP);

    await click("Descartar e começar outra venda");
    await click("Descartar venda");
    await goOnline();

    expectNoDate();
  });
});

describe("a data que o app apagou", () => {
  const blank = createBlankSaleForm(() => "d1");

  it("volta só para o campo vazio", () => {
    expect(formWithDroppedDate(blank, "2026-11-02T09:15").occurredAtLocal).toBe(
      "2026-11-02T09:15"
    );
    const dated = { ...blank, occurredAtLocal: "2026-11-01T18:40" };
    expect(formWithDroppedDate(dated, "2026-11-02T09:15")).toBe(dated);
  });
});

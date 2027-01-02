// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../../lib/current-organization";
import { browserStorage } from "../../lib/current-organization-model";
import { sessionStorageOrNull } from "../../sales/sale-attempt-storage";
import { readSaleDraft } from "../../sales/sale-draft-storage";
import type { NamespaceKey } from "../namespace";
import type { OutboxCommand } from "../outbox/command";
import type { Outbox } from "../outbox/outbox";

const listBalances = vi.hoisted(() => vi.fn());
const navigateInApp = vi.hoisted(() => vi.fn());

vi.mock("../../lib/orpc", () => ({
  orpcClient: { inventory: { listBalances } },
}));
vi.mock("../../app-shell/address", () => ({ navigateInApp }));
vi.mock("./logout-control", () => ({
  LogoutNotices: () => null,
  useLogout: () => ({
    blocked: null,
    busy: false,
    message: null,
    start: () => undefined,
  }),
}));

import { finishSaleRedo } from "../sale-redo-storage";
import { AttentionPage } from "./attention-page";
import { RuntimeContext } from "./runtime-context";

const uuid = (n: number) =>
  `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;
const ORG = uuid(2);
const MUG = uuid(10);
const NAMESPACE = uuid(3) as NamespaceKey;
const REFUSED = uuid(500);
const NEW_SALE = uuid(501);
const SAO_PAULO = "America/Sao_Paulo";
const NOW = new Date("2026-11-11T15:00:00.000Z");
const REDO = "Refazer esta venda";

const refusedSale: OutboxCommand = {
  attempts: 1,
  baseVersion: null,
  commandId: REFUSED,
  createdAt: "2026-11-10T20:00:00.000Z",
  deviceId: uuid(1),
  lastAttemptAt: null,
  lease: "lease",
  organizationId: ORG,
  payload: {
    adjustments: [],
    items: [
      {
        chargedUnitPrice: "35.00",
        listedUnitPrice: "40.00",
        quantity: 2,
        variantId: MUG,
      },
    ],
    occurredAt: "2026-11-10T20:00:00.000Z",
    payment: {
      anticipationRequested: false,
      installmentPlan: null,
      installments: null,
      method: "cash",
    },
    recordedAt: "2026-11-10T20:00:00.000Z",
  },
  rejection: {
    at: "2026-11-10T21:00:00.000Z",
    code: "invalid_creation_time",
  },
  seq: 1,
  status: "rejected",
  type: "sale.confirm",
};

const balance = {
  isDefaultVariant: true,
  listPrice: "35.00",
  movingAverageCost: null,
  productId: uuid(20),
  productName: "Caneca",
  productStatus: "active",
  quantity: 10,
  sku: null,
  updatedAt: null,
  values: [],
  variantId: MUG,
  version: 1,
};

const outbox = {
  snapshot: () => Promise.resolve({ commands: [refusedSale] }),
} as unknown as Outbox;
const snapshot = {
  counts: { pending: 0, rejected: 1, sending: 0 },
  online: true,
  phase: "ready",
  reason: null,
};
const runtime = {
  context: () => ({ lease: "lease", outbox }),
  getSnapshot: () => snapshot,
  namespaceKey: () => NAMESPACE,
  refreshCounts: () => Promise.resolve(),
  subscribe: () => () => undefined,
  syncNow: () => Promise.resolve(),
};

function openAttention() {
  return render(
    <RuntimeContext.Provider value={runtime as never}>
      <StaticOrganizationProvider
        organization={{
          id: ORG,
          name: "Loja do teste",
          role: "owner" as const,
          timezone: SAO_PAULO,
        }}
      >
        <AttentionPage />
      </StaticOrganizationProvider>
    </RuntimeContext.Provider>
  );
}

const actionNames = () =>
  [...document.querySelectorAll("li[data-cause] button")]
    .map((button) => button.textContent)
    .filter((name) => name !== "Detalhes");

beforeEach(() => {
  window.sessionStorage.clear();
  window.localStorage.clear();
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  listBalances.mockResolvedValue({ entries: [balance] });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  listBalances.mockReset();
  navigateInApp.mockReset();
});

describe("Pendências: a sale refused for the clock of the device", () => {
  it("opens Vender filled and, once the new sale is confirmed, only discards the old one", async () => {
    const user = userEvent.setup();
    const first = openAttention();
    await screen.findByRole("button", { name: REDO });
    // said in the error tone, as the refusals about the account are
    expect(
      document.querySelector("li[data-cause] svg")?.getAttribute("class")
    ).toContain("text-destructive");
    await user.click(screen.getByRole("button", { name: REDO }));

    await waitFor(() =>
      expect(navigateInApp).toHaveBeenCalledExactlyOnceWith("/sales")
    );
    const draft = readSaleDraft(sessionStorageOrNull(), ORG, NOW, SAO_PAULO);
    if (draft.kind !== "restored") {
      throw new Error("Vender was not filled");
    }
    expect(draft.draft.form.items).toMatchObject([
      { chargedUnitPrice: "35,00", quantity: "2", variantId: MUG },
    ]);

    // what Vender does when the sale of this draft is confirmed
    first.unmount();
    expect(
      finishSaleRedo(
        browserStorage(),
        NAMESPACE,
        draft.draft.startedAt,
        NEW_SALE
      )
    ).toBe(true);
    openAttention();

    await screen.findByText(
      "Você já refez esta venda: a venda nova foi confirmada ou guardada neste aparelho. Esta, recusada, pode ser descartada sem perder nada."
    );
    expect(actionNames()).toEqual(["Descartar a venda recusada…"]);
    // the long label wraps inside the card instead of widening the page
    expect(
      screen.getByRole("button", { name: "Descartar a venda recusada…" })
        .className
    ).toContain("whitespace-normal");
  });
});

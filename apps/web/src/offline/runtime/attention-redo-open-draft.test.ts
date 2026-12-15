import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readSaleDraft, writeSaleDraft } from "../../sales/sale-draft-storage";
import type { NamespaceKey } from "../namespace";
import type { OutboxCommand } from "../outbox/command";
import type { Outbox } from "../outbox/outbox";
import { finishSaleRedo } from "../sale-redo-storage";

const listBalances = vi.hoisted(() => vi.fn());

vi.mock("../../lib/orpc", () => ({
  orpcClient: { inventory: { listBalances } },
}));

import { REDO_BUSY_MESSAGE } from "../sale-redo";
import { redoSale } from "./attention-page";

const uuid = (n: number) =>
  `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;
const ORG = uuid(2);
const MUG = uuid(10);
const NAMESPACE = uuid(3) as NamespaceKey;
const REFUSED = uuid(500);
const OTHER_REFUSED = uuid(501);
const SAO_PAULO = "America/Sao_Paulo";

// 23:55 in São Paulo (UTC−3), the evening before
const REDONE_AT = new Date("2026-11-11T02:55:00.000Z");
const A_MINUTE_LATER = new Date("2026-11-11T02:56:00.000Z");

const refusedSale = (commandId: string): OutboxCommand => ({
  attempts: 1,
  baseVersion: null,
  commandId,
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
  rejection: { at: "2026-11-10T21:00:00.000Z", code: "authorization_revoked" },
  seq: 1,
  status: "rejected",
  type: "sale.confirm",
});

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

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    removeItem: (key: string) => {
      map.delete(key);
    },
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
}

const outbox = {
  snapshot: () =>
    Promise.resolve({
      commands: [refusedSale(REFUSED), refusedSale(OTHER_REFUSED)],
    }),
} as unknown as Outbox;

const redo = (refusedCommandId: string) =>
  redoSale(refusedCommandId, outbox, ORG, NAMESPACE, SAO_PAULO);

describe("redoing a refused sale while Vender already holds a draft", () => {
  beforeEach(() => {
    vi.stubGlobal("window", {
      localStorage: memoryStorage(),
      sessionStorage: memoryStorage(),
    });
    listBalances.mockResolvedValue({ entries: [balance] });
    vi.useFakeTimers({ now: REDONE_AT, toFake: ["Date"] });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    listBalances.mockReset();
  });

  it("opens Vender again when the draft is the redo of the same refused sale", async () => {
    expect(await redo(REFUSED)).toBe("opened");

    expect(await redo(REFUSED)).toBe("opened");
    expect(listBalances).toHaveBeenCalledTimes(1);
  });

  it("tells the person to finish the sale in progress when the draft is the redo of another refused sale", async () => {
    expect(await redo(REFUSED)).toBe("opened");

    expect(await redo(OTHER_REFUSED)).toEqual({ message: REDO_BUSY_MESSAGE });
  });

  it("tells the person to finish the sale in progress when the redo of this refused sale was replaced by a newer draft", async () => {
    expect(await redo(REFUSED)).toBe("opened");
    const draft = readSaleDraft(
      window.sessionStorage,
      ORG,
      REDONE_AT,
      SAO_PAULO
    );
    if (draft.kind !== "restored") {
      throw new Error("the redo should have left a draft");
    }
    vi.setSystemTime(A_MINUTE_LATER);
    writeSaleDraft(window.sessionStorage, ORG, {
      ...draft.draft,
      startedAt: A_MINUTE_LATER.toISOString(),
      updatedAt: A_MINUTE_LATER.toISOString(),
    });

    expect(await redo(REFUSED)).toEqual({ message: REDO_BUSY_MESSAGE });
  });

  it("tells the person to finish the sale in progress when the draft is the redo of this refused sale but the new sale was already recorded", async () => {
    expect(await redo(REFUSED)).toBe("opened");
    const draft = readSaleDraft(
      window.sessionStorage,
      ORG,
      REDONE_AT,
      SAO_PAULO
    );
    if (draft.kind !== "restored") {
      throw new Error("the redo should have left a draft");
    }
    expect(
      finishSaleRedo(
        window.localStorage,
        NAMESPACE,
        draft.draft.startedAt,
        uuid(600)
      )
    ).toBe(true);

    expect(await redo(REFUSED)).toEqual({ message: REDO_BUSY_MESSAGE });
  });
});

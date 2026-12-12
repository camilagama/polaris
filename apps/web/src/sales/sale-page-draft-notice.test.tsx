// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { Suspense } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import {
  DRAFT_EXPIRED_MESSAGE,
  DRAFT_UNREADABLE_MESSAGE,
} from "./sale-draft-restore";
import {
  peekSaleDraft,
  readSaleDraft,
  SALE_DRAFT_KEY_PREFIX,
  writeSaleDraft,
} from "./sale-draft-storage";
import { createBlankSaleForm } from "./sale-form-model";

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    inventory: {
      listBalances: () => Promise.resolve({ entries: [], more: false }),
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
const SAO_PAULO = "America/Sao_Paulo";
const NOW = new Date("2026-11-11T03:05:00.000Z");
const STARTED = "2026-11-10T15:00:00.000Z";
const DRAFT_KEY = `${SALE_DRAFT_KEY_PREFIX}${ORG}`;

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    removeItem: (key: string) => {
      data.delete(key);
    },
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
}

function seedExpired(storage: Pick<Storage, "setItem">) {
  let next = 0;
  const form = createBlankSaleForm(() => {
    next += 1;
    return `draft-${next}`;
  });
  writeSaleDraft(storage as never, ORG, {
    form,
    startedAt: STARTED,
    updatedAt: "2026-11-10T20:00:00.000Z",
  });
}

function legacyItem() {
  return {
    chargedUnitPrice: "40,00",
    draftId: "item-1",
    label: "Camiseta · Azul",
    listedUnitPrice: "40,00",
    productId: "0199c2d0-0000-7000-8000-0000000000f1",
    quantity: "1",
    variantId: "0199c2d0-0000-7000-8000-0000000000b1",
  };
}

function suspendOnce() {
  let settled = false;
  const gate = new Promise<void>((resolve) => {
    setTimeout(() => {
      settled = true;
      resolve();
    }, 0);
  });
  return function Gate() {
    if (!settled) {
      throw gate;
    }
    return null;
  };
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  window.sessionStorage.clear();
});

afterEach(() => {
  vi.useRealTimers();
  cleanup();
  vi.restoreAllMocks();
});

describe("a leitura do rascunho que o render pode repetir", () => {
  it.each([
    ["vencido", DRAFT_EXPIRED_MESSAGE, "expired"],
    ["ilegível", DRAFT_UNREADABLE_MESSAGE, "unreadable"],
  ] as const)(
    "rascunho %s: duas leituras seguidas dão o mesmo resultado e só o assentamento apaga",
    (_name, _message, kind) => {
      const storage = memoryStorage();
      if (kind === "expired") {
        seedExpired(storage);
      } else {
        storage.setItem(DRAFT_KEY, "{quebrado");
      }

      expect(peekSaleDraft(storage, ORG, NOW, SAO_PAULO)).toEqual({ kind });
      expect(peekSaleDraft(storage, ORG, NOW, SAO_PAULO)).toEqual({ kind });
      expect(storage.data.has(DRAFT_KEY)).toBe(true);

      expect(readSaleDraft(storage, ORG, NOW, SAO_PAULO)).toEqual({ kind });
      expect(storage.data.size).toBe(0);
      expect(readSaleDraft(storage, ORG, NOW, SAO_PAULO)).toEqual({
        kind: "none",
      });
    }
  );
});

describe("a leitura de um rascunho da versão anterior", () => {
  it("duas leituras seguidas dão o mesmo rascunho e deixam só a chave atual", () => {
    const storage = memoryStorage();
    const legacyKey = `polaris.sale.draft.v1:${ORG}`;
    let next = 0;
    const { split: _split, ...legacyForm } = createBlankSaleForm(() => {
      next += 1;
      return `draft-${next}`;
    });
    storage.setItem(
      legacyKey,
      JSON.stringify({
        form: { ...legacyForm, items: [{ ...legacyItem() }] },
        startedAt: "2026-11-11T03:01:00.000Z",
      })
    );

    const first = peekSaleDraft(storage, ORG, NOW, SAO_PAULO);
    const second = peekSaleDraft(storage, ORG, NOW, SAO_PAULO);

    expect(first.kind).toBe("restored");
    expect(second).toEqual(first);
    expect([...storage.data.keys()]).toEqual([DRAFT_KEY]);
  });
});

describe("a venda abre com o rascunho recusado depois de um render descartado", () => {
  it.each([
    ["vencido", DRAFT_EXPIRED_MESSAGE],
    ["ilegível", DRAFT_UNREADABLE_MESSAGE],
  ] as const)(
    "rascunho %s: o aviso aparece e a chave some",
    async (name, message) => {
      if (name === "vencido") {
        seedExpired(window.sessionStorage);
      } else {
        window.sessionStorage.setItem(DRAFT_KEY, "{quebrado");
      }
      const Gate = suspendOnce();
      const reads = vi.spyOn(window.sessionStorage, "getItem");

      render(
        <StaticOrganizationProvider organization={ORGANIZATION}>
          <Suspense fallback={null}>
            <SalePage />
            <Gate />
          </Suspense>
        </StaticOrganizationProvider>
      );

      expect(await screen.findByText(message)).toBeTruthy();
      const draftReads = reads.mock.calls.filter(([key]) => key === DRAFT_KEY);
      expect(draftReads.length).toBeGreaterThanOrEqual(2);
      expect(window.sessionStorage.getItem(DRAFT_KEY)).toBeNull();
    }
  );
});

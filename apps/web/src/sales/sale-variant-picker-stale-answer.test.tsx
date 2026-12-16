// @vitest-environment happy-dom
import type { InventoryBalanceEntryReadModel } from "@polaris/contracts";
import { getConfig } from "@testing-library/dom";
import {
  act,
  cleanup,
  configure,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FormEvent } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VariantSearch } from "./sale-variant-picker";

type Entries = InventoryBalanceEntryReadModel[];

const reads = vi.hoisted(() => ({
  search: (_query: string): Promise<unknown> => Promise.resolve(null),
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    inventory: {
      listBalances: (input: { query?: string }) =>
        reads.search(input.query ?? "").then((result) => {
          const { entries } = result as { entries: Entries };
          return { entries, nextCursor: null };
        }),
    },
  },
}));

const FIELD = "Produto ou variante";
const SEARCHING = "Buscando variantes…";
const NO_PRODUCT = "Cadastre um produto para vender.";
const NO_MATCH_ZZZ = /Nenhuma variante com “zzz”/;
const NO_MATCH_AZUL = /Nenhuma variante com “azul”/;
const NO_MATCH_ANY = /Nenhuma variante com/;
const OLD_SHIRT = "Camiseta Azul";
const NEW_SHIRT = "Camiseta Verde";

function entry(n: number, productName: string) {
  return {
    isDefaultVariant: true,
    listPrice: null,
    movingAverageCost: null,
    productId: "11111111-1111-4111-8111-111111111111",
    productName,
    productStatus: "active",
    quantity: 3,
    sku: `CAM-${n}`,
    updatedAt: "2026-10-09T12:00:00.000Z",
    values: [],
    variantId: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    version: 1,
  } as InventoryBalanceEntryReadModel;
}

const waiting = new Map<string, ((entries: Entries) => void)[]>();
const requested: string[] = [];

function search(query: string) {
  requested.push(query);
  return new Promise<{ entries: Entries; more: boolean }>((resolve) => {
    const queue = waiting.get(query) ?? [];
    queue.push((entries) => resolve({ entries, more: false }));
    waiting.set(query, queue);
  });
}

reads.search = search;

const picked = vi.fn();
const submitted = vi.fn();

function handleSubmit(event: FormEvent<HTMLFormElement>) {
  event.preventDefault();
  submitted();
}

type Way = "server" | "device";

function mount(way: Way) {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const user = userEvent.setup({ delay: null });
  render(
    <form onSubmit={handleSubmit}>
      <VariantSearch
        error={undefined}
        id="line"
        localSearch={way === "device" ? search : undefined}
        onPick={picked}
        organizationId="org-1"
      />
    </form>
  );
  return user;
}

const field = () => screen.getByLabelText(FIELD) as HTMLInputElement;
const spoken = () =>
  document.querySelector("p[role=status]")?.textContent ?? null;
const popup = () => document.querySelector("[data-slot=combobox-content]");
const optionNames = () =>
  screen.queryAllByRole("option").map((option) => option.textContent ?? "");

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

async function answer(query: string, entries: Entries) {
  const resolve = waiting.get(query)?.shift();
  if (!resolve) {
    throw new Error(`no read is waiting for "${query}"`);
  }
  await act(async () => {
    resolve(entries);
    await vi.advanceTimersByTimeAsync(0);
  });
}

async function openWith(way: Way, firstAnswer: Entries) {
  const user = mount(way);
  await answer("", firstAnswer);
  act(() => field().focus());
  fireEvent.click(field());
  act(() => {
    fireEvent.keyDown(field(), { key: "ArrowDown" });
  });
  return user;
}

type User = ReturnType<typeof userEvent.setup>;

async function typeText(user: User, value: string) {
  await act(async () => {
    await user.clear(field());
    if (value !== "") {
      await user.type(field(), value);
    }
  });
}

async function typeAndSettle(user: User, query: string, entries: Entries) {
  await typeText(user, query);
  await advance(250);
  await answer(query, entries);
}

const restoreWrapper = getConfig().asyncWrapper;

beforeEach(() => {
  vi.useFakeTimers();
  configure({ asyncWrapper: (callback) => callback() });
  waiting.clear();
  requested.length = 0;
  picked.mockReset();
  submitted.mockReset();
});

afterEach(() => {
  configure({ asyncWrapper: restoreWrapper });
  cleanup();
  vi.useRealTimers();
});

describe.each([
  ["servidor", "server"],
  ["sem conexão", "device"],
] as const)(
  "Vender, busca de variante: resposta que não é a do campo (%s)",
  (_name, way) => {
    describe("busca anterior sem resultado", () => {
      it("com outro nome digitado, diz que busca e só diz 'Nenhuma variante' com o texto respondido", async () => {
        const user = await openWith(way, [entry(1, OLD_SHIRT)]);
        await typeAndSettle(user, "zzz", []);
        expect(screen.getByText(NO_MATCH_ZZZ)).toBeTruthy();

        await typeText(user, "azul");
        expect(screen.getByText(SEARCHING)).toBeTruthy();
        expect(screen.queryByText(NO_MATCH_ANY)).toBeNull();
        await advance(250);
        expect(requested.at(-1)).toBe("azul");
        expect(screen.getByText(SEARCHING)).toBeTruthy();
        expect(screen.queryByText(NO_MATCH_ANY)).toBeNull();

        await answer("azul", []);
        expect(screen.getByText(NO_MATCH_AZUL)).toBeTruthy();
      });

      it("com o campo limpo, não mostra o convite para cadastrar produto e não fecha a lista", async () => {
        const user = await openWith(way, [entry(1, OLD_SHIRT)]);
        await typeAndSettle(user, "zzz", []);

        await typeText(user, "");
        expect(screen.queryByText(NO_PRODUCT)).toBeNull();
        expect(popup()).not.toBeNull();
        expect(screen.getByText(SEARCHING)).toBeTruthy();
        await advance(250);
        expect(screen.queryByText(NO_PRODUCT)).toBeNull();
        expect(popup()).not.toBeNull();

        await answer("", [entry(1, OLD_SHIRT)]);
        expect(optionNames()).toHaveLength(1);
        expect(screen.queryByText(NO_PRODUCT)).toBeNull();
      });

      it("mostra o convite só quando a busca sem texto responde vazio", async () => {
        mount(way);
        expect(screen.queryByText(NO_PRODUCT)).toBeNull();
        await answer("", []);
        expect(screen.getByText(NO_PRODUCT)).toBeTruthy();
      });

      it("um espaço no fim do texto não muda o que está na tela", async () => {
        const user = await openWith(way, [entry(1, OLD_SHIRT)]);
        await typeAndSettle(user, "zzz", []);
        await typeText(user, "zzz ");
        expect(screen.getByText(NO_MATCH_ZZZ)).toBeTruthy();
        expect(screen.queryByText(SEARCHING)).toBeNull();
      });
    });

    describe("busca anterior com opções", () => {
      it("o Enter antes da resposta não escolhe nem envia a venda; depois dela escolhe a primeira nova", async () => {
        const user = await openWith(way, [entry(1, OLD_SHIRT)]);
        await typeAndSettle(user, "azul", [entry(2, OLD_SHIRT)]);
        expect(optionNames()).toEqual([expect.stringContaining(OLD_SHIRT)]);

        await typeText(user, "verde");
        expect(optionNames()).toEqual([expect.stringContaining(OLD_SHIRT)]);
        await advance(250);
        await act(async () => {
          await user.keyboard("{Enter}");
        });
        expect(picked).not.toHaveBeenCalled();
        expect(submitted).not.toHaveBeenCalled();

        await answer("verde", [
          entry(3, NEW_SHIRT),
          entry(4, "Camiseta Verde 2"),
        ]);
        await act(async () => {
          await user.keyboard("{Enter}");
        });
        expect(picked).toHaveBeenCalledTimes(1);
        expect(picked.mock.calls[0]?.[0].productName).toBe(NEW_SHIRT);
        expect(submitted).not.toHaveBeenCalled();
      });

      it("o toque numa opção visível a escolhe durante a espera", async () => {
        const user = await openWith(way, [entry(1, OLD_SHIRT)]);
        await typeAndSettle(user, "azul", [entry(2, OLD_SHIRT)]);
        await typeText(user, "verde");
        await advance(250);
        await act(async () => {
          await user.click(screen.getByRole("option"));
        });
        expect(picked).toHaveBeenCalledTimes(1);
        expect(picked.mock.calls[0]?.[0].productName).toBe(OLD_SHIRT);
      });

      it("marca a lista como ocupada e cala a contagem até a resposta atual chegar", async () => {
        const user = await openWith(way, [entry(1, OLD_SHIRT)]);
        await typeAndSettle(user, "azul", [entry(2, OLD_SHIRT)]);
        expect(spoken()).toBe("1 variante encontrada.");
        expect(popup()?.getAttribute("aria-busy")).toBeNull();

        await typeText(user, "verde");
        expect(popup()?.getAttribute("aria-busy")).toBe("true");
        expect(spoken()).toBe("");
        await advance(250);
        await answer("verde", [entry(3, NEW_SHIRT)]);
        expect(popup()?.getAttribute("aria-busy")).toBeNull();
        expect(spoken()).toBe("1 variante encontrada.");
      });

      it("um espaço no fim do texto mantém a resposta como atual", async () => {
        const user = await openWith(way, [entry(1, OLD_SHIRT)]);
        await typeAndSettle(user, "azul", [entry(2, OLD_SHIRT)]);
        await typeText(user, "azul ");
        expect(popup()?.getAttribute("aria-busy")).toBeNull();
        expect(spoken()).toBe("1 variante encontrada.");
        await act(async () => {
          await user.keyboard("{Enter}");
        });
        expect(picked).toHaveBeenCalledTimes(1);
      });
    });
  }
);

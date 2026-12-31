// @vitest-environment happy-dom
import type { InventoryBalanceEntryReadModel } from "@polaris/contracts";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps, FormEvent } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VariantSearch } from "./sale-variant-picker";
import { pickerView } from "./sale-variant-picker-model";

const mocks = vi.hoisted(() => ({ listBalances: vi.fn() }));

vi.mock("../lib/orpc", () => ({
  orpcClient: { inventory: { listBalances: mocks.listBalances } },
}));

const FIELD = "Produto ou variante";
const NEW_PRODUCT = "Cadastrar produto";
const NEW_PRODUCT_HREF = "/products?novo=1";
const NO_MATCH = /Nenhuma variante com “zzz”\. Confira o nome/;
const SEARCHING = /Buscando variantes…/;

const SHIRT = {
  isDefaultVariant: true,
  listPrice: null,
  movingAverageCost: null,
  productId: "11111111-1111-4111-8111-111111111111",
  productName: "Camiseta Azul",
  productStatus: "active",
  quantity: 3,
  sku: "CAM-1",
  updatedAt: null,
  values: [],
  variantId: "22222222-2222-4222-8222-222222222222",
  version: 1,
} as InventoryBalanceEntryReadModel;

interface Result {
  entries: InventoryBalanceEntryReadModel[];
  more: boolean;
}

/** A store with one product: the empty text finds it, "zzz" finds nothing. */
const answerFor = (query: string): Promise<Result> =>
  Promise.resolve({ entries: query === "zzz" ? [] : [SHIRT], more: false });

const SOURCES = [
  ["servidor", undefined],
  ["sem conexão", answerFor],
] as const;

/** What a press on a link would have done: happy-dom would try to load the page. */
let followed: { href: string | null; listOpen: boolean }[] = [];

function followLink(event: Event) {
  const link = (event.target as Element).closest("a");
  if (link) {
    event.preventDefault();
    followed.push({
      href: link.getAttribute("href"),
      listOpen: popup() !== null,
    });
  }
}

function mount(props: Partial<ComponentProps<typeof VariantSearch>> = {}) {
  const submitted = vi.fn((event: FormEvent) => event.preventDefault());
  render(
    <form onSubmit={submitted}>
      <VariantSearch
        error={undefined}
        id="line"
        onPick={vi.fn()}
        organizationId="org-1"
        {...props}
      />
      {/* the form goes on after the field, as in the sale: Tab must not skip the suggestions for it */}
      <button type="button">Depois do campo</button>
    </form>
  );
  return { submitted, user: userEvent.setup() };
}

const field = () => screen.getByLabelText<HTMLInputElement>(FIELD);
const popup = () => document.querySelector("[data-slot=combobox-content]");
const newProductLink = () =>
  screen.queryByRole("link", { hidden: true, name: NEW_PRODUCT });

beforeEach(() => {
  followed = [];
  document.addEventListener("click", followLink);
  mocks.listBalances.mockReset();
  mocks.listBalances.mockImplementation((input: { query?: string }) =>
    answerFor(input.query ?? "").then((result) => ({
      entries: result.entries,
      nextCursor: null,
    }))
  );
});

afterEach(() => {
  document.removeEventListener("click", followLink);
  cleanup();
});

describe("pickerView: a busca sem resultado leva ao produto novo", () => {
  it("o endereço é o da loja vazia, sem o texto buscado", () => {
    const view = pickerView(
      {
        status: "ready",
        value: { answeredFor: "zzz", entries: [], more: false },
      },
      "zzz"
    );
    expect(view).toEqual({
      href: NEW_PRODUCT_HREF,
      kind: "no-match",
      message:
        "Nenhuma variante com “zzz”. Confira o nome, a variante ou o SKU.",
    });
  });
});

describe.each(SOURCES)(
  "busca sem resultado na Nova venda (%s)",
  (_name, localSearch) => {
    async function searchNothing(
      props: Partial<ComponentProps<typeof VariantSearch>> = {}
    ) {
      const mounted = mount({ localSearch, ...props });
      await mounted.user.type(field(), "zzz");
      await screen.findByText(NO_MATCH);
      return mounted;
    }

    it("mostra a frase e o botão, e o toque segue o link com a lista aberta", async () => {
      const { user } = await searchNothing();
      const link = screen.getByRole("link", {
        hidden: true,
        name: NEW_PRODUCT,
      });
      expect(popup()?.contains(link)).toBe(true);
      await user.click(link);
      expect(followed).toEqual([{ href: NEW_PRODUCT_HREF, listOpen: true }]);
    });

    it("só pelo teclado: Tab do campo leva ao botão e Enter o segue, sem enviar a venda", async () => {
      const { submitted, user } = await searchNothing();
      await user.tab();
      expect(document.activeElement).toBe(newProductLink());
      expect(popup()).not.toBeNull();
      await user.keyboard("{Enter}");
      expect(followed).toEqual([{ href: NEW_PRODUCT_HREF, listOpen: true }]);
      expect(submitted).not.toHaveBeenCalled();
    });

    it("do botão, Shift+Tab volta ao campo com a lista aberta", async () => {
      const { user } = await searchNothing();
      await user.tab();
      await user.tab({ shift: true });
      expect(document.activeElement).toBe(field());
      expect(newProductLink()).not.toBeNull();
    });

    it("do botão, Tab passa por Limpar busca, segue para o que vem depois do campo e fecha a lista", async () => {
      const { user } = await searchNothing();
      await user.tab();
      await user.tab();
      expect(document.activeElement?.getAttribute("aria-label")).toBe(
        "Limpar busca"
      );
      await user.tab();
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Depois do campo" })
      );
      expect(popup()).toBeNull();
    });

    it("do botão, Esc fecha a lista e o foco volta ao campo", async () => {
      const { user } = await searchNothing();
      await user.tab();
      await user.keyboard("{Escape}");
      expect(popup()).toBeNull();
      expect(document.activeElement).toBe(field());
    });

    it("em Trocar, ir ao botão não cancela a troca", async () => {
      const onCancel = vi.fn();
      const { user } = await searchNothing({ autoFocus: true, onCancel });
      await user.tab();
      expect(document.activeElement).toBe(newProductLink());
      await user.keyboard("{Enter}");
      expect(followed).toHaveLength(1);
      expect(onCancel).not.toHaveBeenCalled();
    });

    it("não aparece com resultado", async () => {
      const { user } = mount({ localSearch });
      await user.click(field());
      await screen.findByRole("option");
      expect(newProductLink()).toBeNull();
    });
  }
);

describe("o botão não aparece enquanto a busca não respondeu ou falhou", () => {
  it("buscando pela primeira vez", async () => {
    const { user } = mount({
      localSearch: () => new Promise<Result>(() => undefined),
    });
    await user.click(field());
    expect(screen.getByText(SEARCHING)).toBeTruthy();
    expect(newProductLink()).toBeNull();
  });

  it("buscando de novo depois de uma busca sem resultado", async () => {
    const { user } = mount({ localSearch: answerFor });
    await user.type(field(), "zzz");
    await screen.findByText(NO_MATCH);
    await user.type(field(), "a");
    expect(screen.getByText(SEARCHING)).toBeTruthy();
    expect(newProductLink()).toBeNull();
  });

  it("com erro de leitura", async () => {
    const { user } = mount({
      localSearch: () => Promise.reject(new Error("falhou")),
    });
    await user.click(field());
    await act(async () => {
      await Promise.resolve();
    });
    expect(
      await screen.findByRole("button", {
        hidden: true,
        name: "Tentar novamente",
      })
    ).toBeTruthy();
    expect(newProductLink()).toBeNull();
  });
});

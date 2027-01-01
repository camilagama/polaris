// @vitest-environment happy-dom
import type { InventoryBalanceEntryReadModel } from "@polaris/contracts";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps, FormEvent } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ThumbnailLoaderProvider } from "../catalog/product-thumbnail";
import type { ThumbnailLoader } from "../catalog/thumbnail-queue";
import { MediaThumbsFlagProvider } from "../lib/media-thumbs-flag";
import { VariantSearch } from "./sale-variant-picker";

const mocks = vi.hoisted(() => ({ listBalances: vi.fn() }));

vi.mock("../lib/orpc", () => ({
  orpcClient: { inventory: { listBalances: mocks.listBalances } },
}));

const FIELD = "Produto ou variante";
const NO_PRODUCT = "Cadastre um produto para vender.";
const MORE_HINT = /Mostrando as primeiras 20 variantes/;
const ONE_FOUND = "1 variante encontrada.";
const PICK_ERROR = "Escolha um produto.";
const BLUE = /Camiseta Azul/;
const GREEN = /Camiseta Verde/;
const COVER = "0199c2d0-0000-7000-8000-0000000000c1";

function entry(n: number, productName: string, cover: string | null = null) {
  return {
    coverAssetId: cover,
    isDefaultVariant: true,
    listPrice: null,
    movingAverageCost: null,
    productId: "11111111-1111-4111-8111-111111111111",
    productName,
    productStatus: "active",
    quantity: 3,
    sku: `CAM-${n}`,
    updatedAt: null,
    values: [],
    variantId: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    version: 1,
  } as InventoryBalanceEntryReadModel;
}

interface Result {
  entries: InventoryBalanceEntryReadModel[];
  more: boolean;
}

const found = (...entries: InventoryBalanceEntryReadModel[]) =>
  Promise.resolve<Result>({ entries, more: false });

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
      <button type="submit">Confirmar</button>
    </form>
  );
  return { submitted, user: userEvent.setup() };
}

const field = () => screen.getByLabelText<HTMLInputElement>(FIELD);
const popup = () => document.querySelector("[data-slot=combobox-content]");
const spoken = () => document.querySelector("p[role=status]")?.textContent;

const flush = () =>
  act(async () => {
    await new Promise((resolve) => window.setTimeout(resolve, 0));
  });

beforeEach(() => {
  mocks.listBalances.mockReset();
});

afterEach(cleanup);

describe("as sugestões do servidor", () => {
  it("com mais variantes além das primeiras, a lista diz para refinar a busca", async () => {
    mocks.listBalances.mockResolvedValue({
      entries: [entry(1, "Camiseta Azul")],
      nextCursor: "mais",
    });
    const { user } = mount();
    await user.click(field());
    expect(await screen.findByText(MORE_HINT)).toBeTruthy();
  });

  it("com as miniaturas ligadas, a sugestão mostra a capa do produto", async () => {
    mocks.listBalances.mockImplementation((input: { withCover?: boolean }) =>
      Promise.resolve({
        entries: [
          entry(1, "Camiseta Azul", input.withCover ? COVER : undefined),
        ],
        nextCursor: null,
      })
    );
    const loader = {
      setSequence: () => undefined,
      show: () => () => undefined,
      subscribe: () => () => undefined,
      url: (assetId: string) => (assetId === COVER ? "blob:capa" : null),
    } as unknown as ThumbnailLoader;
    const user = userEvent.setup();
    render(
      <MediaThumbsFlagProvider value>
        <ThumbnailLoaderProvider loader={loader}>
          <VariantSearch
            error={undefined}
            id="line"
            onPick={vi.fn()}
            organizationId="org-1"
          />
        </ThumbnailLoaderProvider>
      </MediaThumbsFlagProvider>
    );
    await user.click(field());
    const option = await screen.findByRole("option", { name: BLUE });
    expect(option.querySelector("img")?.getAttribute("src")).toBe("blob:capa");
  });
});

describe("a busca no aparelho", () => {
  it("a resposta atrasada de um texto antigo não troca a lista do texto atual", async () => {
    const waiting = new Map<string, (result: Result) => void>();
    const localSearch = vi.fn((query: string) =>
      query === ""
        ? found()
        : new Promise<Result>((resolve) => {
            waiting.set(query, resolve);
          })
    );
    const { user } = mount({ localSearch });
    await flush();
    await user.type(field(), "az");
    await waitFor(() => expect(waiting.has("az")).toBe(true));
    await user.clear(field());
    await user.type(field(), "verde");
    await waitFor(() => expect(waiting.has("verde")).toBe(true));
    await act(async () => {
      waiting.get("verde")?.({
        entries: [entry(2, "Camiseta Verde")],
        more: false,
      });
      await Promise.resolve();
    });
    await act(async () => {
      waiting.get("az")?.({
        entries: [entry(1, "Camiseta Azul")],
        more: false,
      });
      await Promise.resolve();
    });
    expect(screen.getByRole("option", { name: GREEN })).toBeTruthy();
    expect(screen.queryByRole("option", { name: BLUE })).toBeNull();
  });

  it("enquanto a primeira leitura não chega, a lista se diz ocupada", async () => {
    const { user } = mount({
      localSearch: () => new Promise<Result>(() => undefined),
    });
    await user.click(field());
    expect(popup()?.getAttribute("aria-busy")).toBe("true");
  });

  it("não anuncia a contagem antes de a pessoa abrir a lista", async () => {
    const { user } = mount({
      localSearch: () => found(entry(1, "Camiseta Azul")),
    });
    await flush();
    expect(spoken()).toBe("");
    await user.click(field());
    expect(spoken()).toBe(ONE_FOUND);
  });

  it("loja sem produto: o convite aparece uma vez e o toque no campo não abre lista", async () => {
    const { user } = mount({ localSearch: () => found() });
    await screen.findByText(NO_PRODUCT);
    await user.click(field());
    expect(popup()).toBeNull();
    expect(screen.getAllByText(NO_PRODUCT)).toHaveLength(1);
  });

  it("o texto digitado continua no campo depois de a pessoa sair sem escolher", async () => {
    const { user } = mount({
      localSearch: () => found(entry(1, "Camiseta Azul")),
    });
    await user.type(field(), "azul");
    await user.keyboard("{Escape}");
    expect(popup()).toBeNull();
    await user.tab();
    expect(field().value).toBe("azul");
  });

  it("Enter no campo com a lista fechada não envia a venda", async () => {
    const { submitted, user } = mount({
      localSearch: () => found(entry(1, "Camiseta Azul")),
    });
    await flush();
    act(() => field().focus());
    expect(popup()).toBeNull();
    await user.keyboard("{Enter}");
    expect(submitted).not.toHaveBeenCalled();
  });
});

describe("a recusa da linha sem produto", () => {
  it("escreve o motivo e marca o campo como inválido, ligado a ele", () => {
    mount({ error: PICK_ERROR, localSearch: () => found() });
    expect(screen.getByText(PICK_ERROR)).toBeTruthy();
    expect(field().getAttribute("aria-invalid")).toBe("true");
    const describedBy = field().getAttribute("aria-describedby") ?? "";
    expect(
      describedBy
        .split(" ")
        .map((id) => document.getElementById(id)?.textContent)
    ).toEqual([PICK_ERROR, "Produto, variante ou SKU"]);
  });
});

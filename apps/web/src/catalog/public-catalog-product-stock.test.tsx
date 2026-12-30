// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const server = vi.hoisted(() => ({
  balances: vi.fn(),
  list: vi.fn(),
  publish: vi.fn(),
  setup: vi.fn(),
  unpublish: vi.fn(),
}));

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionReturn: () => true,
  workerAnswers: () => Promise.resolve(true),
}));
vi.mock("../lib/current-organization", () => ({
  useCurrentOrganization: () => ({
    organization: { role: "owner", timezone: "America/Sao_Paulo" },
    organizationId: "org-a",
  }),
}));
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    inventory: { listBalances: server.balances },
    product: { list: server.list },
    publicCatalog: {
      publishProducts: server.publish,
      setup: server.setup,
      unpublishProducts: server.unpublish,
    },
  },
}));
vi.mock("../app-shell/screen-title", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../app-shell/screen-title")>()),
  useTabActive: () => true,
}));

const { PublicCatalogPage } = await import("./public-catalog-page");
const { HideValuesButton } = await import("@/ui/hidden-values");

const MUG = "7f3a9c1e-2b4d-4e6f-8a1b-3c5d7e9f0a12";
const PLATE = "1b2d4f6a-8c0e-4a2b-9d3f-5e7a9c1b3d5f";
const NAMES: Readonly<Record<string, string>> = {
  [MUG]: "Caneca",
  [PLATE]: "Prato",
};
const OUT_OF_STOCK = "Sem saldo";

interface Variant {
  productId: string;
  quantity: number;
}

interface BalancesInput {
  cursor?: string;
  limit: number;
  stock: string;
}

interface Page {
  entries: Variant[];
  nextCursor: string | null;
}

/** What the server answers: the filter first, then a page of `limit` from where the cursor stopped. */
function pageOf(variants: Variant[], input: BalancesInput): Page {
  const kept =
    input.stock === "with_stock"
      ? variants.filter((variant) => variant.quantity > 0)
      : variants;
  const from = Number(input.cursor ?? 0);
  const to = from + input.limit;
  return {
    entries: kept.slice(from, to),
    nextCursor: to < kept.length ? String(to) : null,
  };
}

function stockIs(...variants: Variant[]) {
  server.balances.mockImplementation((input: BalancesInput) =>
    Promise.resolve(pageOf(variants, input))
  );
}

/** One full page of another product, so whatever comes after it is only on the second page. */
const FULL_PAGE = Array.from({ length: 100 }, () => ({
  productId: PLATE,
  quantity: 1,
}));

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, reject, resolve };
}

/** Each call of the balances waits for the test to answer it. */
function heldBalances() {
  const calls: {
    answer: ReturnType<typeof deferred<Page>>;
    signal: AbortSignal;
  }[] = [];
  server.balances.mockImplementation(
    (_input: BalancesInput, { signal }: { signal: AbortSignal }) => {
      const answer = deferred<Page>();
      calls.push({ answer, signal });
      return answer.promise;
    }
  );
  return calls;
}

function answerWith({
  price = "49.90" as string | null,
  products = [MUG] as string[],
  shown = [] as string[],
  variants = true,
} = {}) {
  // a new list on every read, as from the network
  server.list.mockImplementation(() =>
    Promise.resolve({
      products: products.map((id) => ({
        id,
        name: NAMES[id],
        ...(variants && {
          variants: [{ listPrice: price, sku: null, values: [] }],
        }),
      })),
    })
  );
  server.setup.mockResolvedValue({
    enabled: true,
    profile: null,
    publicOrigin: "https://catalogo.example",
    publishedProductIds: shown,
  });
}

const switchOf = (name: string) =>
  screen.getByRole("switch", { name: `Mostrar ${name} no catálogo` });
const text = (element: Element | null) =>
  (element?.textContent ?? "").replace(/\s+/g, " ").trim();
const rowText = (name: string) => text(switchOf(name).closest("li"));
/** The row without the copy that only describes the switch while the values are hidden. */
const shownRowText = (name: string) => {
  const row = switchOf(name).closest("li")?.cloneNode(true) as Element;
  for (const element of row.querySelectorAll("[hidden]")) {
    element.remove();
  }
  return text(row);
};
const descriptionOf = (name: string) =>
  (switchOf(name).getAttribute("aria-describedby") ?? "")
    .split(" ")
    .filter(Boolean)
    .map((id) => text(document.getElementById(id)));

/** Lets every answer already given reach the screen. */
const settle = () => act(() => new Promise<void>((done) => setImmediate(done)));

async function renderPage() {
  const view = render(
    <>
      <HideValuesButton />
      <PublicCatalogPage />
    </>
  );
  await screen.findByRole("switch", { name: "Mostrar Caneca no catálogo" });
  await settle();
  return view;
}

const valuesButton = () =>
  screen.queryByRole("button", { name: "Esconder valores" });

describe("o catálogo público: a linha do produto diz Sem saldo", () => {
  beforeEach(() => {
    for (const mock of Object.values(server)) {
      mock.mockReset();
    }
    server.publish.mockResolvedValue({});
    server.unpublish.mockResolvedValue({});
  });
  afterEach(() => {
    // the choice is kept by the module between tests: it goes back to showing before the screen goes away
    const button = valuesButton();
    if (button?.getAttribute("aria-pressed") === "true") {
      fireEvent.click(button);
    }
    cleanup();
  });

  it("pede só as variantes com saldo, 100 por vez", async () => {
    answerWith();
    stockIs();
    await renderPage();

    expect(server.balances).toHaveBeenCalledTimes(1);
    expect(server.balances.mock.calls[0]?.[0]).toEqual({
      limit: 100,
      organizationId: "org-a",
      stock: "with_stock",
    });
  });

  it("todas as variantes com saldo zero: a linha e a descrição do interruptor dizem", async () => {
    answerWith();
    stockIs({ productId: MUG, quantity: 0 }, { productId: MUG, quantity: 0 });
    await renderPage();

    expect(rowText("Caneca")).toContain("CanecaR$ 49,90 · Sem saldo");
    expect(descriptionOf("Caneca")).toEqual(["R$ 49,90 · Sem saldo"]);
  });

  it("uma variante com saldo e outra sem: a linha fica como está", async () => {
    answerWith();
    stockIs({ productId: MUG, quantity: 0 }, { productId: MUG, quantity: 2 });
    await renderPage();

    expect(server.balances).toHaveBeenCalledTimes(1);
    expect(rowText("Caneca")).toContain("CanecaR$ 49,90");
    expect(rowText("Caneca")).not.toContain(OUT_OF_STOCK);
    expect(descriptionOf("Caneca")).toEqual(["R$ 49,90"]);
  });

  it("produto que nunca teve entrada, sem preço: Sem preço · Sem saldo", async () => {
    answerWith({ price: null, products: [MUG, PLATE] });
    stockIs({ productId: PLATE, quantity: 3 });
    await renderPage();

    expect(rowText("Caneca")).toContain("CanecaSem preço · Sem saldo");
    expect(descriptionOf("Caneca")).toEqual(["Sem preço · Sem saldo"]);
    expect(rowText("Prato")).not.toContain(OUT_OF_STOCK);
  });

  it("com os valores escondidos, o interruptor lê o valor mascarado e o Sem saldo", async () => {
    answerWith();
    stockIs();
    await renderPage();

    fireEvent.click(valuesButton() as HTMLElement);

    expect(descriptionOf("Caneca")).toEqual(["valor escondido · Sem saldo"]);
    expect(shownRowText("Caneca")).toContain(OUT_OF_STOCK);
  });

  it("sem a linha de preço não há Sem saldo", async () => {
    answerWith({ variants: false });
    stockIs();
    await renderPage();

    expect(server.balances).toHaveBeenCalledTimes(1);
    expect(rowText("Caneca")).not.toContain(OUT_OF_STOCK);
    expect(switchOf("Caneca").hasAttribute("aria-describedby")).toBe(false);
  });

  it("saldo só na segunda página não diz Sem saldo", async () => {
    answerWith({ products: [MUG, PLATE] });
    stockIs(...FULL_PAGE, { productId: MUG, quantity: 1 });
    await renderPage();

    expect(server.balances).toHaveBeenCalledTimes(2);
    expect(server.balances.mock.calls[1]?.[0]).toEqual({
      cursor: "100",
      limit: 100,
      organizationId: "org-a",
      stock: "with_stock",
    });
    expect(rowText("Caneca")).not.toContain(OUT_OF_STOCK);
    expect(rowText("Prato")).not.toContain(OUT_OF_STOCK);
  });

  it("uma página por vez, e nada é dito antes da última", async () => {
    answerWith({ products: [MUG, PLATE] });
    const calls = heldBalances();
    await renderPage();

    expect(calls).toHaveLength(1);
    calls[0]?.answer.resolve({ entries: [], nextCursor: "100" });
    await settle();
    expect(calls).toHaveLength(2);
    expect(rowText("Caneca")).not.toContain(OUT_OF_STOCK);

    calls[1]?.answer.resolve({ entries: [], nextCursor: null });
    await settle();
    expect(rowText("Caneca")).toContain(OUT_OF_STOCK);
  });

  it.each([
    ["primeira", 0],
    ["segunda", 1],
  ])(
    "falha na %s página: a tela fica sem Sem saldo e sem erro",
    async (_label, failing) => {
      answerWith({ products: [MUG, PLATE] });
      const calls = heldBalances();
      await renderPage();
      const before = text(document.body);
      const alertsBefore = screen.queryAllByRole("alert").length;

      if (failing === 1) {
        calls[0]?.answer.resolve({ entries: [], nextCursor: "100" });
        await settle();
      }
      calls[failing]?.answer.reject(new Error("balances_failed"));
      await settle();

      expect(calls).toHaveLength(failing + 1);
      expect(text(document.body)).toBe(before);
      expect(text(document.body)).not.toContain(OUT_OF_STOCK);
      expect(screen.queryAllByRole("alert")).toHaveLength(alertsBefore);
      expect(descriptionOf("Caneca")).toEqual(["R$ 49,90"]);
    }
  );

  it("com a leitura de saldo presa, a busca e os interruptores funcionam", async () => {
    answerWith({ products: [MUG, PLATE] });
    heldBalances();
    await renderPage();

    expect(server.balances).toHaveBeenCalledTimes(1);
    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "pra" },
    });
    expect(screen.queryAllByRole("switch")).toHaveLength(1);
    fireEvent.click(switchOf("Prato"));
    await settle();

    expect(server.publish).toHaveBeenCalledWith({
      organizationId: "org-a",
      productIds: [PLATE],
    });
  });

  it("reler a lista cancela a leitura em curso, e a resposta velha não escreve", async () => {
    answerWith();
    const calls = heldBalances();
    await renderPage();

    fireEvent.click(switchOf("Caneca"));
    await settle();

    expect(calls).toHaveLength(2);
    await vi.waitFor(() => expect(calls[0]?.signal.aborted).toBe(true));
    calls[1]?.answer.resolve({
      entries: [{ productId: MUG, quantity: 1 }],
      nextCursor: null,
    });
    await settle();
    // the read left behind answers last, saying nothing has stock
    calls[0]?.answer.resolve({ entries: [], nextCursor: "100" });
    await settle();

    expect(calls).toHaveLength(2);
    expect(rowText("Caneca")).not.toContain(OUT_OF_STOCK);
  });

  it("enquanto a lista e o saldo são relidos, a resposta anterior não é dita", async () => {
    answerWith();
    const calls = heldBalances();
    await renderPage();
    calls[0]?.answer.resolve({ entries: [], nextCursor: null });
    await settle();
    expect(rowText("Caneca")).toContain(OUT_OF_STOCK);

    const list = deferred<unknown>();
    server.list.mockReturnValueOnce(list.promise);
    fireEvent.click(switchOf("Caneca"));
    await settle();

    // the list has not answered yet: no new read of the balances either
    expect(calls).toHaveLength(1);
    expect(rowText("Caneca")).not.toContain(OUT_OF_STOCK);

    list.resolve({
      products: [
        {
          id: MUG,
          name: "Caneca",
          variants: [{ listPrice: "49.90", sku: null, values: [] }],
        },
      ],
    });
    await settle();
    expect(calls).toHaveLength(2);
    expect(rowText("Caneca")).not.toContain(OUT_OF_STOCK);
  });

  it("sair da tela cancela a leitura e não pede a página seguinte", async () => {
    answerWith();
    const calls = heldBalances();
    const view = await renderPage();

    view.unmount();

    await vi.waitFor(() => expect(calls[0]?.signal.aborted).toBe(true));
    calls[0]?.answer.resolve({ entries: [], nextCursor: "100" });
    await settle();
    expect(calls).toHaveLength(1);
  });

  it.each([
    ["no catálogo", [MUG], "true"],
    ["fora do catálogo", [] as string[], "false"],
  ])(
    "sem saldo e %s: o interruptor e o publicado não mudam",
    async (_label, shown, checked) => {
      answerWith({ shown });
      stockIs();
      await renderPage();

      expect(rowText("Caneca")).toContain(OUT_OF_STOCK);
      expect(switchOf("Caneca").getAttribute("aria-checked")).toBe(checked);
      expect(switchOf("Caneca").getAttribute("aria-disabled")).toBeNull();
      expect(server.publish).not.toHaveBeenCalled();
      expect(server.unpublish).not.toHaveBeenCalled();
    }
  );
});

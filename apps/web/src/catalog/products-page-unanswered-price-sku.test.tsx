// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const organizationId = "org_1";
const jacket: ProductReadModel = {
  archivedAt: null,
  categoryId: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  deletedAt: null,
  description: null,
  id: "0199c2d0-0000-7000-8000-000000000021",
  name: "Jaqueta",
  organizationId,
  status: "active",
  updatedAt: "2026-10-14T12:00:00.000Z",
  version: 1,
};

const shirt: ProductReadModel = {
  ...jacket,
  id: "0199c2d0-0000-7000-8000-000000000022",
  name: "Camisa",
};

const listing = vi.hoisted(() => ({
  setProducts: (_next: unknown[]): void => undefined,
}));

const getVariants = vi.fn();
const setVariantListPrice = vi.fn();
const setVariantSku = vi.fn();
const update = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    billing: { readPlan: () => Promise.reject(new Error("no plan")) },
    product: {
      getVariants: (input: unknown) => getVariants(input),
      setVariantListPrice: (input: unknown) => setVariantListPrice(input),
      setVariantSku: (input: unknown) => setVariantSku(input),
      update: (input: unknown) => update(input),
    },
  },
}));

vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => ({
    dataVersion: 0,
    online: true,
    runtime: { syncNow: () => Promise.resolve() },
    stores: {
      writer: {
        rows: () => Promise.resolve([]),
        upsert: () => Promise.resolve(),
      },
    },
  }),
}));

vi.mock("./use-products-data", async () => {
  const { useState } = await import("react");
  return {
    useProductsData: () => {
      const [products, setProducts] = useState<ProductReadModel[]>([
        jacket,
        shirt,
      ]);
      listing.setProducts = (next) => setProducts(next as ProductReadModel[]);
      return {
        categories: [],
        isLoading: false,
        loadError: null,
        products,
        refresh: () => undefined,
        syncStates: new Map(),
      };
    },
  };
});

vi.mock("../lib/motion-level", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/motion-level")>()),
  useMotionLevel: () => "none" as const,
}));

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionOnline: () => true,
}));

import { TabPanelScope } from "../app-shell/screen-title";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { leaveForReturn } from "../lib/kept-for-return";
import { ProductsPage } from "./products-page";

const left = (name: string) =>
  `“${name}” mudou em outro aparelho e saiu desta lista.`;
const unsaved = (name: string) =>
  `${left(name)} Suas alterações não foram salvas.`;
const MAY_BE_SAVED = /Pode ter sido salva/;
const NAME_FIELD = /Nome do produto/;
const NO_ACCESS = /Sua conta não tem acesso/;
const CHECK_AND_RETRY = /Confira os dados e tente novamente/;

interface Send {
  button: string;
  field: RegExp;
  mock: typeof setVariantSku;
  name: string;
  other: () => Send;
  typed: string;
}

const PRICE: Send = {
  button: "Salvar preço",
  field: /^Preço de tabela ·/,
  mock: setVariantListPrice,
  name: "preço",
  other: () => SKU,
  typed: "61,90",
};
const SKU: Send = {
  button: "Salvar SKU",
  field: /^SKU ·/,
  mock: setVariantSku,
  name: "SKU",
  other: () => PRICE,
  typed: "JAQ-01",
};

function configurationOf(productId: string, version: number) {
  return {
    configured: true,
    options: [],
    productId,
    productVersion: version,
    variants: [
      {
        id: `${productId}-v1`,
        isDefault: true,
        listPrice: null,
        position: 1,
        sku: null,
        values: [],
        version: 1,
      },
    ],
  };
}

beforeEach(() => {
  listing.setProducts = () => undefined;
  getVariants.mockImplementation(({ id }: { id: string }) =>
    Promise.resolve(configurationOf(id, 1))
  );
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

function renderPage() {
  return render(
    <StaticOrganizationProvider
      organization={{
        id: organizationId,
        name: "Loja do teste",
        role: "owner",
        timezone: "America/Sao_Paulo",
      }}
    >
      <TabPanelScope>
        <ProductsPage />
      </TabPanelScope>
    </StaticOrganizationProvider>
  );
}

type User = ReturnType<typeof userEvent.setup>;

async function open(user: User, name: string) {
  await user.click(
    await screen.findByRole("button", { name: `Editar ${name}` })
  );
  await screen.findByRole("dialog");
}

const toVariants = async (user: User) => {
  await user.click(screen.getByRole("tab", { name: "Variantes" }));
  await screen.findByRole("button", { name: PRICE.button });
};

async function openVariants(user: User, name: string) {
  await open(user, name);
  await toVariants(user);
}

async function send(user: User, kind: Send, text = kind.typed) {
  const field = screen.getByRole("textbox", { name: kind.field });
  await user.clear(field);
  if (text !== "") {
    await user.type(field, text);
  }
  await user.click(screen.getByRole("button", { name: kind.button }));
}

/** The answer is lost while the product is still listed: the section says it may have been saved. */
async function sendWithoutAnswer(user: User, kind: Send) {
  kind.mock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  await send(user, kind);
  await screen.findByText(MAY_BE_SAVED);
}

/** The next save of a section is answered: the product it writes to, one version later. */
function answersNext(kind: Send, product: ProductReadModel) {
  kind.mock.mockResolvedValueOnce({
    changed: true,
    configuration: configurationOf(product.id, 2),
    product: { ...product, version: 2 },
  });
}

async function sendAndSave(user: User, kind: Send) {
  answersNext(kind, jacket);
  await send(user, kind);
  await screen.findByText(`${kind === PRICE ? "Preço" : "SKU"} salvo.`);
}

const listWithout = (gone: ProductReadModel) =>
  act(() =>
    listing.setProducts([jacket, shirt].filter((item) => item.id !== gone.id))
  );

const closeByEsc = async (user: User) => {
  await user.keyboard("{Escape}");
  await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
};

async function expectNoClaim(name: string) {
  await screen.findByText(left(name));
  expect(screen.queryByText(unsaved(name))).toBeNull();
  await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
}

async function expectClaim(name: string) {
  await screen.findByText(unsaved(name));
  expect(screen.queryByRole("alert")).toBeNull();
}

const saidMayBeSaved = () =>
  expect(screen.getByRole("alert").textContent).toMatch(MAY_BE_SAVED);

describe.each([PRICE, SKU])(
  "envio de $name e o produto sai da lista",
  (kind) => {
    it("sem resposta: não diz que não foram salvas, e o 'pode ter sido salva' continua na tela", async () => {
      const user = userEvent.setup();
      renderPage();
      await openVariants(user, "Jaqueta");
      await sendWithoutAnswer(user, kind);

      listWithout(jacket);

      await expectNoClaim("Jaqueta");
      saidMayBeSaved();
    });

    it("recusado: diz que as alterações não foram salvas", async () => {
      const user = userEvent.setup();
      renderPage();
      await openVariants(user, "Jaqueta");
      kind.mock.mockRejectedValueOnce({ code: "FORBIDDEN" });
      await send(user, kind);
      await screen.findByRole("alert");

      listWithout(jacket);

      await expectClaim("Jaqueta");
    });

    it("uma recusa depois não responde o envio sem resposta: segue sem afirmar, e a recusa não fica na tela", async () => {
      const user = userEvent.setup();
      renderPage();
      await openVariants(user, "Jaqueta");
      await sendWithoutAnswer(user, kind);
      kind.mock.mockRejectedValueOnce({ code: "FORBIDDEN" });
      await send(user, kind);
      await screen.findByText(NO_ACCESS);

      listWithout(jacket);

      await expectNoClaim("Jaqueta");
      expect(screen.queryByRole("alert")).toBeNull();
    });

    it("uma recusa nos Dados depois não apaga a dúvida desta seção, e a frase dela volta à tela", async () => {
      const user = userEvent.setup();
      renderPage();
      await openVariants(user, "Jaqueta");
      await sendWithoutAnswer(user, kind);
      await user.click(screen.getByRole("tab", { name: "Dados" }));
      const name = screen.getByRole("textbox", { name: NAME_FIELD });
      await user.clear(name);
      await user.type(name, "Casaco");
      update.mockRejectedValueOnce({ code: "CONFLICT" });
      await user.click(
        screen.getByRole("button", { name: "Salvar alterações" })
      );
      await screen.findByText(CHECK_AND_RETRY);

      listWithout(jacket);

      await expectNoClaim("Jaqueta");
      saidMayBeSaved();
    });

    it("salvo depois com resposta: o que se digita em seguida volta a contar como não salvo", async () => {
      const user = userEvent.setup();
      renderPage();
      await openVariants(user, "Jaqueta");
      await sendWithoutAnswer(user, kind);
      await sendAndSave(user, kind);
      await user.type(screen.getByRole("textbox", { name: kind.field }), "9");

      listWithout(jacket);

      await expectClaim("Jaqueta");
    });

    it("nada enviado não é resposta: o envio anterior segue sem resposta", async () => {
      const user = userEvent.setup();
      renderPage();
      await openVariants(user, "Jaqueta");
      await sendWithoutAnswer(user, kind);
      await send(user, kind, "");
      await screen.findByText("Nada mudou.");
      // typed and not sent: only the earlier send keeps the notice from claiming
      await user.type(screen.getByRole("textbox", { name: kind.field }), "9");

      listWithout(jacket);

      await expectNoClaim("Jaqueta");
      expect(kind.mock).toHaveBeenCalledTimes(1);
    });

    it("o salvar do outro envio não limpa a marca deste", async () => {
      const user = userEvent.setup();
      renderPage();
      await openVariants(user, "Jaqueta");
      await sendWithoutAnswer(user, kind);
      await sendAndSave(user, kind.other());

      listWithout(jacket);

      await expectNoClaim("Jaqueta");
      saidMayBeSaved();
    });

    it("o envio sem resposta de outro produto não apaga o deste", async () => {
      const user = userEvent.setup();
      renderPage();
      await openVariants(user, "Jaqueta");
      await sendWithoutAnswer(user, kind);
      await closeByEsc(user);
      await openVariants(user, "Camisa");
      await sendWithoutAnswer(user, kind);
      await closeByEsc(user);
      await openVariants(user, "Jaqueta");
      // typed and not sent: only the mark of this product keeps the notice from claiming
      await user.type(screen.getByRole("textbox", { name: kind.field }), "9");

      listWithout(jacket);

      await expectNoClaim("Jaqueta");
      // the dialog closed since that send: its sentence is not said again
      expect(screen.queryByRole("alert")).toBeNull();
    });

    it("a resposta que se perde com o diálogo já fechado também marca o envio", async () => {
      const user = userEvent.setup();
      renderPage();
      await openVariants(user, "Jaqueta");
      let lose = (_cause: unknown): void => undefined;
      kind.mock.mockReturnValueOnce(
        new Promise((_resolve, reject) => {
          lose = reject;
        })
      );
      await send(user, kind);
      await closeByEsc(user);
      await act(async () => lose(new TypeError("Failed to fetch")));
      await openVariants(user, "Jaqueta");

      listWithout(jacket);

      await expectNoClaim("Jaqueta");
    });

    it("a resposta que se perde com o diálogo fechado vale depois de sair da tela e voltar", async () => {
      const user = userEvent.setup();
      const first = renderPage();
      await openVariants(user, "Jaqueta");
      let lose = (_cause: unknown): void => undefined;
      kind.mock.mockReturnValueOnce(
        new Promise((_resolve, reject) => {
          lose = reject;
        })
      );
      await send(user, kind);
      await closeByEsc(user);
      await act(async () => lose(new TypeError("Failed to fetch")));
      act(() => leaveForReturn());
      first.unmount();
      renderPage();
      await openVariants(user, "Jaqueta");

      listWithout(jacket);

      await expectNoClaim("Jaqueta");
    });

    it("vale também depois de sair da tela e voltar", async () => {
      const user = userEvent.setup();
      const first = renderPage();
      await openVariants(user, "Jaqueta");
      await sendWithoutAnswer(user, kind);
      await closeByEsc(user);
      act(() => leaveForReturn());
      first.unmount();
      renderPage();
      await openVariants(user, "Jaqueta");

      listWithout(jacket);

      await expectNoClaim("Jaqueta");
    });
  }
);

describe("duas dúvidas do mesmo produto e 'Cancelar'", () => {
  it.each([PRICE, SKU])(
    "preço e SKU sem resposta, só o $name salvo depois: o outro segue sem resposta",
    async (saved) => {
      const user = userEvent.setup();
      renderPage();
      await openVariants(user, "Jaqueta");
      await sendWithoutAnswer(user, PRICE);
      SKU.mock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
      await send(user, SKU);
      await vi.waitFor(() =>
        expect(screen.getAllByText(MAY_BE_SAVED)).toHaveLength(2)
      );
      await sendAndSave(user, saved);

      listWithout(jacket);

      await expectNoClaim("Jaqueta");
      saidMayBeSaved();
    }
  );

  it("'Cancelar' descarta o que foi enviado: o que se digita depois conta como não salvo", async () => {
    const user = userEvent.setup();
    renderPage();
    await openVariants(user, "Jaqueta");
    await sendWithoutAnswer(user, PRICE);
    await user.click(screen.getByRole("tab", { name: "Dados" }));
    await user.click(screen.getByRole("button", { name: "Cancelar" }));
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await openVariants(user, "Jaqueta");
    await user.type(screen.getByRole("textbox", { name: PRICE.field }), "9");

    listWithout(jacket);

    await expectClaim("Jaqueta");
  });
});

describe("os Dados sem resposta e um preço salvo depois", () => {
  it("a dúvida dos Dados continua", async () => {
    const user = userEvent.setup();
    renderPage();
    await open(user, "Jaqueta");
    const name = screen.getByRole("textbox", { name: NAME_FIELD });
    await user.clear(name);
    await user.type(name, "Casaco");
    update.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await user.click(screen.getByRole("button", { name: "Salvar alterações" }));
    await screen.findByText(MAY_BE_SAVED);
    await toVariants(user);
    await sendAndSave(user, PRICE);

    listWithout(jacket);

    await expectNoClaim("Jaqueta");
    saidMayBeSaved();
  });
});

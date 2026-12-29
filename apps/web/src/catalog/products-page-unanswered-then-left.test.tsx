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

const update = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    billing: { readPlan: () => Promise.reject(new Error("no plan")) },
    product: { update: (input: unknown) => update(input) },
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
const CHECK_AND_RETRY = /Confira os dados e tente novamente/;

beforeEach(() => {
  listing.setProducts = () => undefined;
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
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

async function typeName(user: User, value: string) {
  const field = screen.getByRole("textbox", { name: NAME_FIELD });
  await user.clear(field);
  await user.type(field, value);
}

const pressSave = (user: User) =>
  user.click(screen.getByRole("button", { name: "Salvar alterações" }));

/** The answer is lost while the product is still listed: the dialog stays and says it may have been saved. */
async function sendWithoutAnswer(user: User) {
  update.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  await pressSave(user);
  await screen.findByText(MAY_BE_SAVED);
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

describe("envio sem resposta e, depois, o produto sai da lista", () => {
  it("o aviso não diz que não foram salvas, e o 'pode ter sido salva' continua na tela", async () => {
    const user = userEvent.setup();
    renderPage();
    await open(user, "Jaqueta");
    await typeName(user, "Casaco");
    await sendWithoutAnswer(user);

    listWithout(jacket);

    await expectNoClaim("Jaqueta");
    expect(screen.getByRole("alert").textContent).toMatch(MAY_BE_SAVED);
  });

  it("vale também depois de fechar com Esc e reabrir", async () => {
    const user = userEvent.setup();
    renderPage();
    await open(user, "Jaqueta");
    await typeName(user, "Casaco");
    await sendWithoutAnswer(user);
    await closeByEsc(user);
    await open(user, "Jaqueta");

    listWithout(jacket);

    await expectNoClaim("Jaqueta");
  });

  it("vale também depois de sair da tela e voltar", async () => {
    const user = userEvent.setup();
    const first = renderPage();
    await open(user, "Jaqueta");
    await typeName(user, "Casaco");
    await sendWithoutAnswer(user);
    await closeByEsc(user);
    act(() => leaveForReturn());
    first.unmount();
    renderPage();
    await open(user, "Jaqueta");

    listWithout(jacket);

    await expectNoClaim("Jaqueta");
  });

  it("uma recusa do envio seguinte não responde o primeiro: segue sem afirmar, e a recusa não fica na tela", async () => {
    const user = userEvent.setup();
    renderPage();
    await open(user, "Jaqueta");
    await typeName(user, "Casaco");
    await sendWithoutAnswer(user);
    update.mockRejectedValueOnce({ code: "CONFLICT" });
    await pressSave(user);
    await screen.findByText(CHECK_AND_RETRY);

    listWithout(jacket);

    await expectNoClaim("Jaqueta");
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("sem envio pendente de resposta, o aviso da saída é o de hoje", () => {
  it("envio recusado: diz que as alterações não foram salvas", async () => {
    const user = userEvent.setup();
    renderPage();
    await open(user, "Jaqueta");
    await typeName(user, "Casaco");
    update.mockRejectedValueOnce({ code: "CONFLICT" });
    await pressSave(user);
    await screen.findByRole("alert");

    listWithout(jacket);

    await screen.findByText(unsaved("Jaqueta"));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("o envio seguinte foi salvo: o que se digita depois volta a contar como não salvo", async () => {
    const user = userEvent.setup();
    renderPage();
    await open(user, "Jaqueta");
    await typeName(user, "Casaco");
    await sendWithoutAnswer(user);
    update.mockResolvedValueOnce({
      changed: true,
      product: { ...jacket, name: "Casaco", version: 2 },
    });
    await pressSave(user);
    await screen.findByText("Produto “Casaco” atualizado.");
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    // the form opens on what was saved, newer than the row the list still has
    await open(user, "Jaqueta");
    await typeName(user, "Blusa");

    listWithout(jacket);

    await screen.findByText(unsaved("Casaco"));
  });

  it("'Cancelar' descarta o que foi enviado: o que se digita depois conta como não salvo", async () => {
    const user = userEvent.setup();
    renderPage();
    await open(user, "Jaqueta");
    await typeName(user, "Casaco");
    await sendWithoutAnswer(user);
    await user.click(screen.getByRole("button", { name: "Cancelar" }));
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await open(user, "Jaqueta");
    await typeName(user, "Blusa");

    listWithout(jacket);

    await screen.findByText(unsaved("Jaqueta"));
  });

  it("o envio sem resposta de um produto não vale para outro", async () => {
    const user = userEvent.setup();
    renderPage();
    await open(user, "Jaqueta");
    await typeName(user, "Casaco");
    await sendWithoutAnswer(user);
    await closeByEsc(user);
    await open(user, "Camisa");
    await typeName(user, "Blusa");

    listWithout(shirt);

    await screen.findByText(unsaved("Camisa"));
  });
});

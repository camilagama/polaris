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

const saved: ProductReadModel = { ...jacket, name: "Casaco", version: 2 };

const listing = vi.hoisted(() => ({
  initial: [] as unknown[],
  link: null as null | {
    onProduct: (product: unknown, variantId: string | null) => void;
  },
  setProducts: (_next: ProductReadModel[]): void => undefined,
}));

const update = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    billing: { readPlan: () => Promise.reject(new Error("no plan")) },
    product: { update: (input: unknown) => update(input) },
  },
}));

vi.mock("./use-products-link", () => ({
  useProductsLink: (
    _workspace: unknown,
    _organizationId: string,
    handlers: NonNullable<typeof listing.link>
  ) => {
    listing.link = handlers;
    return { retry: () => undefined };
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
      const [products, setProducts] = useState<ProductReadModel[]>(
        listing.initial as ProductReadModel[]
      );
      listing.setProducts = setProducts;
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

vi.mock("./product-variants-panel", async () => {
  const { useCallback, useState } = await import("react");
  const { useHoldSwap } = await import("../lib/unsent-work");
  return {
    ProductVariantsPanel: (props: {
      configurationDraft: unknown;
      onConfigurationDraftChange: (id: string, next: unknown) => void;
      product: ProductReadModel;
    }) => {
      const { configurationDraft, onConfigurationDraftChange, product } = props;
      const [dirty, setDirty] = useState(false);
      const type = useCallback(() => {
        setDirty(true);
        onConfigurationDraftChange(product.id, {
          selectedOptions: [],
          valueLines: {},
          variants: [],
        });
      }, [onConfigurationDraftChange, product.id]);
      useHoldSwap(dirty, "Salvar preço");
      return (
        <>
          <button onClick={type} type="button">
            Digitar preço
          </button>
          {configurationDraft === null ? null : <p>Preço guardado</p>}
        </>
      );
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
import { hasUnsentWork } from "../lib/unsent-work";
import { ProductsPage } from "./products-page";

const LEFT = "“Jaqueta” mudou em outro aparelho e saiu desta lista.";
const LEFT_UNSAVED = `${LEFT} Suas alterações não foram salvas.`;
const ANY_LEFT = "mudou em outro aparelho";
const SAVED = "Produto “Casaco” atualizado.";
const NAME_FIELD = /Nome do produto/;

beforeEach(() => {
  listing.initial = [jacket, shirt];
  listing.link = null;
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

function sendOnHold() {
  let resolve!: (value: unknown) => void;
  let reject!: (cause: unknown) => void;
  update.mockReturnValueOnce(
    new Promise((done, fail) => {
      resolve = done;
      reject = fail;
    })
  );
  return {
    loseAnswer: () => act(async () => reject(new TypeError("Failed to fetch"))),
    refuse: () => act(async () => reject({ code: "CONFLICT" })),
    succeed: () => act(async () => resolve({ changed: true, product: saved })),
  };
}

type User = ReturnType<typeof userEvent.setup>;

async function openEditing() {
  const user = userEvent.setup();
  renderPage();
  await user.click(
    await screen.findByRole("button", { name: "Editar Jaqueta" })
  );
  await screen.findByRole("dialog");
  return user;
}

const nameField = () =>
  screen.getByRole("textbox", { name: NAME_FIELD }) as HTMLInputElement;

async function typeName(user: User) {
  await user.clear(nameField());
  await user.type(nameField(), "Casaco");
}

async function save(user: User) {
  await user.click(screen.getByRole("button", { name: "Salvar alterações" }));
  await screen.findByRole("button", { name: "Salvando…" });
}

const leaveList = () => act(() => listing.setProducts([shirt]));

function expectStillWaiting() {
  expect(screen.getByRole("dialog", { name: "Jaqueta" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Salvando…" })).toBeTruthy();
  expect(screen.queryByText(ANY_LEFT, { exact: false })).toBeNull();
}

async function expectNoticeWithFocus(text: string) {
  const notice = await screen.findByText(text);
  await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await vi.waitFor(() =>
    expect(notice.closest('[tabindex="-1"]')).toBe(document.activeElement)
  );
}

async function reopen(user: User, product: ProductReadModel) {
  act(() => listing.setProducts([product, shirt]));
  await user.click(
    screen.getByRole("button", { name: `Editar ${product.name}` })
  );
  await screen.findByRole("dialog");
}

describe("o produto sai da lista relida com o envio dele a caminho", () => {
  it("salvo: a janela espera a resposta, diz que salvou e não guarda rascunho", async () => {
    const send = sendOnHold();
    const user = await openEditing();
    await typeName(user);
    await save(user);

    leaveList();
    expectStillWaiting();
    await send.succeed();

    await expectNoticeWithFocus(SAVED);
    expect(screen.queryByText(ANY_LEFT, { exact: false })).toBeNull();
    expect(hasUnsentWork()).toBe(false);
    await reopen(user, { ...saved, name: "Casaco azul", version: 3 });
    expect(nameField().value).toBe("Casaco azul");
  });

  it("recusado: diz que saiu da lista sem salvar e guarda o que foi digitado", async () => {
    const send = sendOnHold();
    const user = await openEditing();
    await typeName(user);
    await save(user);

    leaveList();
    expectStillWaiting();
    await send.refuse();

    await expectNoticeWithFocus(LEFT_UNSAVED);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(hasUnsentWork()).toBe(true);
    await reopen(user, jacket);
    expect(nameField().value).toBe("Casaco");
  });

  it("sem resposta: diz que saiu da lista e que pode ter sido salvo, sem afirmar que não foi", async () => {
    const send = sendOnHold();
    const user = await openEditing();
    await typeName(user);
    await save(user);

    leaveList();
    expectStillWaiting();
    await send.loseAnswer();

    await expectNoticeWithFocus(LEFT);
    expect(screen.getByRole("alert").textContent).toContain(
      "Pode ter sido salva"
    );
    expect(screen.queryByText(LEFT_UNSAVED)).toBeNull();
    expect(hasUnsentWork()).toBe(true);
    await reopen(user, jacket);
    expect(nameField().value).toBe("Casaco");
  });

  it("salvo com preço por salvar na outra aba: diz que salvou e o que falta, e o digitado fica", async () => {
    const send = sendOnHold();
    const user = await openEditing();
    await user.click(screen.getByRole("tab", { name: "Variantes" }));
    await user.click(screen.getByRole("button", { name: "Digitar preço" }));
    await user.click(screen.getByRole("tab", { name: "Dados" }));
    await typeName(user);
    await save(user);

    leaveList();
    expectStillWaiting();
    await send.succeed();

    await expectNoticeWithFocus(
      `${SAVED} Falta tocar em Salvar preço na aba Variantes.`
    );
    expect(screen.queryByText(ANY_LEFT, { exact: false })).toBeNull();
    expect(hasUnsentWork()).toBe(true);
    await reopen(user, saved);
    expect(nameField().value).toBe("Casaco");
    expect(screen.getByText("Preço guardado")).toBeTruthy();
  });

  it("outro produto não abre, e a resposta só encontra a janela do que foi enviado", async () => {
    const send = sendOnHold();
    const user = await openEditing();
    await typeName(user);
    await save(user);

    leaveList();

    expect(screen.queryByRole("button", { name: "Editar Camisa" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Novo produto" })).toBeNull();
    await user.keyboard("{Escape}");
    act(() => listing.link?.onProduct(shirt, null));
    expectStillWaiting();
    expect(nameField().value).toBe("Casaco");
    const focused = document.activeElement;
    expect(screen.getByRole("dialog").contains(focused)).toBe(true);
    await send.succeed();
    await expectNoticeWithFocus(SAVED);
  });

  it("depois de uma recusa na própria lista, a saída fecha a janela na hora", async () => {
    const send = sendOnHold();
    const user = await openEditing();
    await typeName(user);
    await save(user);
    await send.refuse();
    await screen.findByRole("alert");

    leaveList();

    await expectNoticeWithFocus(LEFT_UNSAVED);
  });
});

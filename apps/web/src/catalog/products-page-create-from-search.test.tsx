// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import {
  cleanup,
  configure,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  create: vi.fn(),
  list: vi.fn(),
  update: vi.fn(),
}));

/** The copy of this device; null is the screen that reads from the server. */
const device = vi.hoisted(() => ({ workspace: null as unknown }));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    billing: { readPlan: () => Promise.reject(new Error("no plan")) },
    category: { list: () => Promise.resolve({ categories: [] }) },
    product: api,
  },
}));

vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => device.workspace,
}));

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
import { keptCount, leaveForReturn } from "../lib/kept-for-return";
import { hasUnsentWork } from "../lib/unsent-work";
import { toLocalProductRow } from "./local-products";
import { ProductsPage } from "./products-page";

const ORGANIZATION = {
  id: "org_1",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};

const product = (
  n: number,
  name: string,
  status: "active" | "archived" = "active"
): ProductReadModel => ({
  archivedAt: status === "archived" ? "2026-10-14T12:00:00.000Z" : null,
  categoryId: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  deletedAt: null,
  description: null,
  id: `0199c2d0-0000-7000-8000-00000000002${n}`,
  name,
  organizationId: ORGANIZATION.id,
  status,
  updatedAt: "2026-10-14T12:00:00.000Z",
  version: 1,
});

const jacket = product(1, "Jaqueta");
const oldShirt = product(2, "Camisa antiga", "archived");

const CREATE = { name: "Cadastrar produto" };
const NEW_BUTTON = { name: "Novo produto" };
const NEW_DIALOG = { name: "Novo produto" };
const NAME_FIELD = /Nome do produto/;
const PRICE_FIELD = /Preço de tabela/;
const NO_RESULT = /Nenhum produto com/;

type User = ReturnType<typeof userEvent.setup>;

function renderPage() {
  const view = render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <TabPanelScope>
        <ProductsPage />
      </TabPanelScope>
    </StaticOrganizationProvider>
  );
  return { ...view, user: userEvent.setup() };
}

const nameField = () =>
  screen.getByRole("textbox", { name: NAME_FIELD }) as HTMLInputElement;
const priceField = () =>
  screen.getByRole("textbox", { name: PRICE_FIELD }) as HTMLInputElement;
const searchBox = () =>
  screen.getByRole("searchbox", { name: "Buscar produto" }) as HTMLInputElement;
const createButton = () => screen.getByRole("button", CREATE);

async function search(user: User, text: string) {
  const box = await screen.findByRole("searchbox", { name: "Buscar produto" });
  await user.clear(box);
  await user.type(box, text);
}

async function openFromSearch(user: User, text: string) {
  await search(user, text);
  await user.click(await screen.findByRole("button", CREATE));
  await screen.findByRole("dialog", NEW_DIALOG);
}

async function openFromHeader(user: User) {
  await user.click(screen.getByRole("button", NEW_BUTTON));
  await screen.findByRole("dialog", NEW_DIALOG);
}

const gone = () =>
  waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

async function pressEscape(user: User) {
  await user.keyboard("{Escape}");
  await gone();
}

/** The submit of the form has the same name as the button of the search, which is out of the tree while it is open. */
async function submit(user: User) {
  await user.click(screen.getByRole("button", CREATE));
}

async function renameAndSubmit(user: User, name: string) {
  await user.clear(nameField());
  await user.type(nameField(), name);
  await submit(user);
  await gone();
}

/** A device without a connection: what is created goes to its queue and to its own rows. */
function offlineWorkspace() {
  let commands: unknown[] = [];
  const rows = new Map<string, unknown[]>([
    ["products", [toLocalProductRow(jacket)]],
  ]);
  const stores = {
    deviceId: "device-1",
    lease: "lease-1",
    organizationId: ORGANIZATION.id,
    outbox: {
      enqueue: (command: object) => {
        const queued = {
          ...command,
          createdAt: "2026-10-14T12:00:00.000Z",
          rejection: null,
          status: "pending",
        };
        commands = [...commands, queued];
        return Promise.resolve(queued);
      },
      snapshot: () => Promise.resolve({ commands }),
    },
    writer: {
      keys: () => Promise.resolve([]),
      rows: (collection: string) => Promise.resolve(rows.get(collection) ?? []),
      upsert: (collection: string, added: unknown[]) => {
        rows.set(collection, [...(rows.get(collection) ?? []), ...added]);
        return Promise.resolve();
      },
    },
  };
  return {
    commands: () => commands,
    workspace: {
      dataVersion: 0,
      online: false,
      runtime: {
        context: () => stores,
        localDataChanged: () => undefined,
        refreshCounts: () => Promise.resolve(),
        syncNow: () => Promise.resolve(),
      },
      stores,
    },
  };
}

// the whole screen in a DOM is slow on a loaded machine
vi.setConfig({ testTimeout: 30_000 });
configure({ asyncUtilTimeout: 10_000 });

beforeEach(() => {
  device.workspace = null;
  for (const mock of Object.values(api)) {
    mock.mockReset();
  }
  api.list.mockImplementation(({ status }: { status: string }) =>
    Promise.resolve({
      products: status === "active" ? [jacket] : [oldShirt],
    })
  );
  api.create.mockImplementation(({ name }: { name: string }) =>
    Promise.resolve(product(3, name.trim()))
  );
  api.update.mockImplementation(({ name }: { name: string }) =>
    Promise.resolve({
      changed: true,
      product: { ...jacket, name, version: 2 },
    })
  );
});

afterEach(cleanup);

describe("Produtos: busca sem resultado oferece Cadastrar produto", () => {
  it("mostra a frase e o botão na aba Ativos, e o botão some quando há resultado", async () => {
    const { user } = renderPage();
    await search(user, "zzz");

    expect(screen.getByText("Nenhum produto com “zzz”.")).toBeTruthy();
    expect(createButton()).toBeTruthy();

    await search(user, "Jaq");
    expect(screen.queryByRole("button", CREATE)).toBeNull();
  });

  it("na aba Arquivados fica só a frase", async () => {
    const { user } = renderPage();
    await search(user, "zzz");
    await user.click(screen.getByRole("tab", { name: "Arquivados" }));

    expect(await screen.findByText("Nenhum produto com “zzz”.")).toBeTruthy();
    expect(screen.queryByRole("button", CREATE)).toBeNull();
  });

  it("loja sem produto continua sem o botão", async () => {
    api.list.mockResolvedValue({ products: [] });
    renderPage();

    expect(await screen.findByText("Nenhum produto ainda.")).toBeTruthy();
    expect(screen.queryByRole("button", CREATE)).toBeNull();
  });

  it("o formulário abre com o nome buscado, sem espaços nas pontas", async () => {
    const { user } = renderPage();
    await openFromSearch(user, "  Calça  ");

    expect(nameField().value).toBe("Calça");
    expect(priceField().value).toBe("");
  });

  it("o nome vindo da busca respeita o limite do campo", async () => {
    const { user } = renderPage();
    await screen.findByRole("button", { name: "Editar Jaqueta" });
    await user.click(searchBox());
    await user.paste("a".repeat(230));
    await user.click(await screen.findByRole("button", CREATE));
    await screen.findByRole("dialog", NEW_DIALOG);

    expect(nameField().value).toBe("a".repeat(200));
  });
});

describe("Produtos: o rascunho e a busca", () => {
  it("rascunho com algo digitado sobrevive ao toque no botão com outra busca", async () => {
    const { user } = renderPage();
    await openFromSearch(user, "Ana");
    await user.type(priceField(), "49,90");
    await pressEscape(user);

    await openFromSearch(user, "Bia");

    expect(nameField().value).toBe("Ana");
    expect(priceField().value).toBe("49,90");
    expect(hasUnsentWork()).toBe(true);
  });

  it("o rascunho digitado em 'Novo produto' volta pelo botão da busca", async () => {
    const { user } = renderPage();
    await screen.findByRole("button", { name: "Editar Jaqueta" });
    await openFromHeader(user);
    await user.type(nameField(), "Boné");
    await pressEscape(user);

    await openFromSearch(user, "Bia");

    expect(nameField().value).toBe("Boné");
  });

  it("aberto pela busca 'Ana', Esc, a busca 'Bia' mostra 'Bia'", async () => {
    const { user } = renderPage();
    await openFromSearch(user, "Ana");
    expect(hasUnsentWork()).toBe(false);
    await pressEscape(user);
    expect(hasUnsentWork()).toBe(false);

    await openFromSearch(user, "Bia");

    expect(nameField().value).toBe("Bia");
  });

  it("aberto pela busca e fechado sem mexer, 'Novo produto' abre vazio", async () => {
    const { user } = renderPage();
    await openFromSearch(user, "Ana");
    await pressEscape(user);

    await openFromHeader(user);

    expect(nameField().value).toBe("");
  });

  it("o nome apagado sem digitar mais nada não vira rascunho", async () => {
    const { user } = renderPage();
    await openFromSearch(user, "Ana");
    await user.clear(nameField());
    expect(hasUnsentWork()).toBe(false);
    await pressEscape(user);

    await openFromSearch(user, "Bia");

    expect(nameField().value).toBe("Bia");
  });

  it("quem volta do 'Conhecer o Pro' ainda compara com o nome da busca", async () => {
    const first = renderPage();
    await openFromSearch(first.user, "Ana");
    await first.user.type(priceField(), "10");
    await pressEscape(first.user);
    leaveForReturn();
    first.unmount();
    expect(keptCount()).toBe(1);

    const { user } = renderPage();
    await screen.findByRole("button", { name: "Editar Jaqueta" });
    await openFromHeader(user);
    expect(nameField().value).toBe("Ana");
    await user.clear(priceField());
    await pressEscape(user);
    await openFromSearch(user, "Bia");

    expect(nameField().value).toBe("Bia");
  });

  it("ao cancelar, o foco volta ao botão da busca e a busca fica", async () => {
    const { user } = renderPage();
    await openFromSearch(user, "Ana");
    await user.click(screen.getByRole("button", { name: "Cancelar" }));
    await gone();

    await waitFor(() => expect(document.activeElement).toBe(createButton()));
    expect(searchBox().value).toBe("Ana");
  });

  it("depois de um envio que falha e da lista relida, 'Cancelar' ainda volta ao botão da busca", async () => {
    api.create.mockRejectedValue(new TypeError("Failed to fetch"));
    const { user } = renderPage();
    await openFromSearch(user, "Ana");
    const reads = api.list.mock.calls.length;
    await submit(user);
    await screen.findByRole("alert");
    await waitFor(() =>
      expect(api.list.mock.calls.length).toBeGreaterThan(reads)
    );
    await user.click(screen.getByRole("button", { name: "Cancelar" }));
    await gone();

    await waitFor(() => expect(document.activeElement).toBe(createButton()));
  });

  it("envio sem resposta: o nome da busca fica guardado e o reenvio repete o mesmo pedido", async () => {
    api.create.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const { user } = renderPage();
    await openFromSearch(user, "Ana");
    await submit(user);
    await screen.findByRole("alert");
    await pressEscape(user);
    expect(searchBox().value).toBe("Ana");

    await openFromSearch(user, "Bia");
    expect(nameField().value).toBe("Ana");
    await submit(user);
    await gone();

    expect(api.create).toHaveBeenCalledTimes(2);
    expect(api.create.mock.calls[1]?.[0]).toEqual(
      api.create.mock.calls[0]?.[0]
    );
  });
});

describe("Produtos: depois de cadastrar, a busca não esconde o produto novo", () => {
  it("o nome trocado que a busca não acha limpa a busca e a lista volta inteira", async () => {
    const { user } = renderPage();
    await openFromSearch(user, "Nada");
    await renameAndSubmit(user, "Bia");

    expect(searchBox().value).toBe("");
    expect(screen.queryByText(NO_RESULT)).toBeNull();
    expect(screen.getByRole("button", { name: "Editar Jaqueta" })).toBeTruthy();
    const notice = await screen.findByText("Produto “Bia” cadastrado.");
    await waitFor(() =>
      expect(document.activeElement?.contains(notice)).toBe(true)
    );
  });

  it("a busca que acha o produto novo fica", async () => {
    const { user } = renderPage();
    await openFromSearch(user, "Bia");
    await submit(user);
    await gone();

    await screen.findByText("Produto “Bia” cadastrado.");
    expect(searchBox().value).toBe("Bia");
  });

  it("vale a regra da lista: palavras fora de ordem ainda acham o produto", async () => {
    const { user } = renderPage();
    await openFromSearch(user, "azul camisa");
    await renameAndSubmit(user, "Camisa Azul");

    await screen.findByText("Produto “Camisa Azul” cadastrado.");
    expect(searchBox().value).toBe("azul camisa");
  });

  it("vale também para o cadastro feito por 'Novo produto'", async () => {
    const { user } = renderPage();
    await search(user, "Jaq");
    await openFromHeader(user);
    await renameAndSubmit(user, "Bia");

    await screen.findByText("Produto “Bia” cadastrado.");
    expect(searchBox().value).toBe("");
  });

  it("envio que falha deixa a busca como está", async () => {
    api.create.mockRejectedValue(new TypeError("Failed to fetch"));
    const { user } = renderPage();
    await openFromSearch(user, "Nada");
    await user.clear(nameField());
    await user.type(nameField(), "Bia");
    await submit(user);
    await screen.findByRole("alert");
    await pressEscape(user);

    expect(searchBox().value).toBe("Nada");
  });

  it("editar um produto para um nome que a busca não acha deixa a busca", async () => {
    const { user } = renderPage();
    await search(user, "Jaq");
    await user.click(screen.getByRole("button", { name: "Editar Jaqueta" }));
    await user.clear(await screen.findByRole("textbox", { name: NAME_FIELD }));
    await user.type(nameField(), "Casaco");
    await user.click(screen.getByRole("button", { name: "Salvar alterações" }));
    await gone();

    await screen.findByText("Produto “Casaco” atualizado.");
    expect(searchBox().value).toBe("Jaq");
  });

  it("sem conexão: o botão abre o formulário, guarda no aparelho e segue a mesma regra", async () => {
    const offline = offlineWorkspace();
    device.workspace = offline.workspace;
    const { user } = renderPage();
    await openFromSearch(user, "Nada");
    expect(nameField().value).toBe("Nada");
    await renameAndSubmit(user, "Bia");

    expect(
      await screen.findByText(
        "Produto “Bia” salvo neste aparelho. Ele será enviado quando a conexão voltar."
      )
    ).toBeTruthy();
    expect(offline.commands()).toHaveLength(1);
    expect(searchBox().value).toBe("");
  });
});

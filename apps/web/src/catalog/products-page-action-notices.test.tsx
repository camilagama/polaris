// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import {
  act,
  cleanup,
  configure,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const archive = vi.fn();
const categoryList = vi.fn();
const deleteCall = vi.fn();
const getVariants = vi.fn();
const productList = vi.fn();
const restore = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    billing: { readPlan: () => Promise.reject(new Error("no plan")) },
    category: { list: () => categoryList() },
    product: {
      archive: (input: unknown) => archive(input),
      delete: (input: unknown) => deleteCall(input),
      getVariants: () => getVariants(),
      list: (input: unknown) => productList(input),
      restore: (input: unknown) => restore(input),
    },
  },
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
import { ProductsPage } from "./products-page";

const organizationId = "org_1";
const ASK_TO_REFRESH =
  "Arquivar “Jaqueta”: O produto mudou em outro lugar. Atualize a lista e tente novamente.";
const ALREADY = /já estava nesse estado/;
const ARCHIVED = /“Jaqueta” arquivado/;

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
  id: `0199c2d0-0000-7000-8000-${String(n).padStart(12, "0")}`,
  name,
  organizationId,
  status,
  updatedAt: "2026-10-14T12:00:00.000Z",
  version: 1,
});
const jacket = product(1, "Jaqueta");

let active: ProductReadModel[] = [];
let archived: ProductReadModel[] = [];

type User = ReturnType<typeof userEvent.setup>;

function renderPage() {
  render(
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
  return userEvent.setup();
}

async function choose(user: User, name: string, item: string) {
  await user.click(
    await screen.findByRole("button", { name: `Mais ações para ${name}` })
  );
  await user.click(await screen.findByRole("menuitem", { name: item }));
}

const archivedAnswer = (changed: boolean) => ({
  changed,
  product: { ...jacket, status: "archived", version: 2 },
});

// the whole screen in a DOM is slow on a loaded machine
configure({ asyncUtilTimeout: 10_000 });

beforeEach(() => {
  active = [jacket];
  archived = [];
  categoryList.mockResolvedValue({ categories: [] });
  getVariants.mockResolvedValue({ variants: [] });
  productList.mockImplementation((input: { status?: string }) =>
    Promise.resolve({
      products: input.status === "archived" ? archived : active,
    })
  );
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("o aviso de arquivar e o Desfazer", { timeout: 30_000 }, () => {
  it("o produto que já estava arquivado não ganha Desfazer", async () => {
    archive.mockResolvedValue(archivedAnswer(false));
    const user = renderPage();

    await choose(user, "Jaqueta", "Arquivar");

    expect(await screen.findByText(ALREADY)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Desfazer" })).toBeNull();
  });

  it("se desfazer falha, o Desfazer continua para tentar de novo", async () => {
    archive.mockResolvedValue(archivedAnswer(true));
    restore.mockRejectedValue(new TypeError("Failed to fetch"));
    const user = renderPage();
    await choose(user, "Jaqueta", "Arquivar");

    await user.click(await screen.findByRole("button", { name: "Desfazer" }));
    await screen.findByRole("alert");

    expect(screen.getByRole("button", { name: "Desfazer" })).toBeTruthy();
    expect(screen.getByText(ARCHIVED)).toBeTruthy();
  });

  it("enquanto desfaz, um segundo toque no Desfazer não pede de novo", async () => {
    archive.mockResolvedValue(archivedAnswer(true));
    restore.mockReturnValue(new Promise(() => undefined));
    const user = renderPage();
    await choose(user, "Jaqueta", "Arquivar");
    const undo = await screen.findByRole("button", { name: "Desfazer" });

    await user.click(undo);
    await user.click(screen.getByRole("button", { name: "Desfazer" }));

    expect(restore).toHaveBeenCalledTimes(1);
  });
});

describe("arquivar recusado porque o produto mudou", {
  timeout: 30_000,
}, () => {
  it("se a releitura termina depois de abrir outro diálogo, o aviso velho não volta", async () => {
    archive.mockRejectedValue(
      Object.assign(new Error("CONFLICT"), { code: "CONFLICT" })
    );
    let finishReread: () => void = () => undefined;
    productList
      .mockResolvedValueOnce({ products: [jacket] })
      .mockReturnValueOnce(
        new Promise((resolve) => {
          finishReread = () => resolve({ products: [jacket] });
        })
      );
    const user = renderPage();
    await choose(user, "Jaqueta", "Arquivar");
    await screen.findByText(ASK_TO_REFRESH);
    await user.click(screen.getByRole("button", { name: "Novo produto" }));
    await screen.findByRole("dialog");

    await act(async () => {
      finishReread();
      await Promise.resolve();
    });

    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("a troca entre Ativos e Arquivados", { timeout: 30_000 }, () => {
  it("a outra lista começa de novo na primeira página, sem herdar o Carregar mais", async () => {
    // one past the page, and clicks without role queries: a full page of rows makes those slow
    const many = (from: number, status: "active" | "archived") =>
      Array.from({ length: 51 }, (_, index) =>
        product(from + index, `Peça ${from + index}`, status)
      );
    active = many(100, "active");
    archived = many(200, "archived");
    const rows = () => document.querySelectorAll("[data-product-id]");
    renderPage();
    fireEvent.click(await screen.findByText("Carregar mais"));
    expect(rows()).toHaveLength(51);

    fireEvent.click(screen.getByText("Arquivados"));

    await screen.findByText("Peça 200");
    expect(rows()).toHaveLength(50);
  });
});

describe("o foco depois de uma exclusão que deu certo", {
  timeout: 30_000,
}, () => {
  it("vai para a aba da lista, e não para o aviso, mesmo depois de uma exclusão anterior ter perdido o item da lista", async () => {
    const coat = product(2, "Casaco", "archived");
    const sock = product(3, "Meia", "archived");
    archived = [product(1, "Jaqueta", "archived"), coat, sock];
    deleteCall
      .mockImplementationOnce(() => {
        archived = [coat, sock];
        return Promise.reject(
          Object.assign(new Error("CONFLICT"), {
            code: "CONFLICT",
            data: { reason: "product_version_conflict" },
          })
        );
      })
      .mockImplementation(() => {
        // the reread stays on the way, so no row is on screen to take the focus
        productList.mockReturnValue(new Promise(() => undefined));
        return Promise.resolve({ product: { ...coat, status: "deleted" } });
      });
    const user = renderPage();
    const remove = async (name: string) => {
      await choose(user, name, "Excluir…");
      await user.type(
        await screen.findByLabelText("Digite o nome do produto para confirmar"),
        name
      );
      await user.click(screen.getByRole("button", { name: "Excluir produto" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    };
    await user.click(await screen.findByRole("tab", { name: "Arquivados" }));
    await remove("Jaqueta");

    await remove("Casaco");

    await screen.findByText("Produto “Casaco” excluído.");
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("tab", { name: "Arquivados" })
      )
    );
  });
});

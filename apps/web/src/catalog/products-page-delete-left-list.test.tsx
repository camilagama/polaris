// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const productList = vi.fn();
const categoryList = vi.fn();
const deleteCall = vi.fn();
const getVariants = vi.fn();
const readPlan = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    billing: { readPlan: (input: unknown) => readPlan(input) },
    category: {
      list: (input: unknown, options?: unknown) => categoryList(input, options),
    },
    product: {
      delete: (input: unknown) => deleteCall(input),
      getVariants: (input: unknown) => getVariants(input),
      list: (input: unknown, options?: unknown) => productList(input, options),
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
const LEFT_LIST = "“Jaqueta” mudou em outro aparelho e saiu desta lista.";
const LEFT_LIST_UNCONFIRMED =
  "“Jaqueta” saiu desta lista. A exclusão pode ter sido concluída.";

const jacket: ProductReadModel = {
  archivedAt: "2026-10-14T12:00:00.000Z",
  categoryId: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  deletedAt: null,
  description: null,
  id: "0199c2d0-0000-7000-8000-000000000021",
  name: "Jaqueta",
  organizationId,
  status: "archived",
  updatedAt: "2026-10-14T12:00:00.000Z",
  version: 1,
};

let archived: ProductReadModel[] = [];

const versionConflict = () =>
  Object.assign(new Error("CONFLICT"), {
    code: "CONFLICT",
    data: { reason: "product_version_conflict" },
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

async function openDeleteDialog(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("tab", { name: "Arquivados" }));
  await user.click(
    await screen.findByRole("button", { name: "Mais ações para Jaqueta" })
  );
  await user.click(await screen.findByRole("menuitem", { name: "Excluir…" }));
  return screen.findByRole("dialog");
}

async function send(user: ReturnType<typeof userEvent.setup>) {
  await user.type(
    await screen.findByLabelText("Digite o nome do produto para confirmar"),
    "Jaqueta"
  );
  await user.click(screen.getByRole("button", { name: "Excluir produto" }));
}

beforeEach(() => {
  archived = [jacket];
  categoryList.mockImplementation(() => Promise.resolve({ categories: [] }));
  readPlan.mockImplementation(() => Promise.reject(new Error("no plan")));
  getVariants.mockImplementation(() => Promise.resolve({ variants: [] }));
  productList.mockImplementation((input: { status?: string }) =>
    Promise.resolve({
      products: input.status === "archived" ? archived : [],
    })
  );
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("Excluir produto cujo item saiu da lista com o diálogo aberto", () => {
  it("depois de uma recusa de conflito, fecha o diálogo e diz que o produto mudou e saiu, com o foco no aviso", async () => {
    const user = userEvent.setup();
    deleteCall.mockImplementation(() => {
      archived = [];
      return Promise.reject(versionConflict());
    });
    renderPage();
    await openDeleteDialog(user);
    await send(user);

    const notice = await screen.findByText(LEFT_LIST);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() =>
      expect(
        document.activeElement?.contains(notice) ||
          notice.contains(document.activeElement)
      ).toBe(true)
    );
    expect(screen.queryByText(LEFT_LIST_UNCONFIRMED)).toBeNull();
  });

  it("depois de um envio sem resposta do servidor, diz que a exclusão pode ter sido concluída", async () => {
    const user = userEvent.setup();
    deleteCall.mockImplementation(() => {
      archived = [];
      return Promise.reject(new TypeError("Failed to fetch"));
    });
    renderPage();
    await openDeleteDialog(user);
    await send(user);

    const notice = await screen.findByText(LEFT_LIST_UNCONFIRMED);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() =>
      expect(
        document.activeElement?.contains(notice) ||
          notice.contains(document.activeElement)
      ).toBe(true)
    );
    expect(screen.queryByText(LEFT_LIST)).toBeNull();
  });

  it("Manter arquivado não mostra aviso nenhum", async () => {
    const user = userEvent.setup();
    renderPage();
    await openDeleteDialog(user);
    await user.click(screen.getByRole("button", { name: "Manter arquivado" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.queryByText("saiu desta lista", { exact: false })).toBeNull();
    expect(screen.queryByText("excluído", { exact: false })).toBeNull();
  });

  it("exclusão que deu certo diz só que o produto foi excluído, mesmo que a lista perca o produto durante o envio", async () => {
    const user = userEvent.setup();
    deleteCall.mockImplementation(() => {
      archived = [];
      return Promise.resolve({ product: { ...jacket, status: "deleted" } });
    });
    renderPage();
    await openDeleteDialog(user);
    await send(user);

    expect(await screen.findByText("Produto “Jaqueta” excluído.")).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.queryByText("saiu desta lista", { exact: false })).toBeNull();
  });
});

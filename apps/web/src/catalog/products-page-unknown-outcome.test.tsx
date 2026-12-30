// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const productList = vi.fn();
const categoryList = vi.fn();
const archive = vi.fn();
const restore = vi.fn();
const update = vi.fn();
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
      archive: (input: unknown) => archive(input),
      delete: (input: unknown) => deleteCall(input),
      getVariants: (input: unknown) => getVariants(input),
      list: (input: unknown, options?: unknown) => productList(input, options),
      restore: (input: unknown) => restore(input),
      update: (input: unknown) => update(input),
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
import { CHANGE_FAULT_UNKNOWN } from "../lib/rpc-error";
import { ProductsPage } from "./products-page";

const organizationId = "org_1";
const NAME_FIELD = /Nome do produto/;
const LEFT_UNCONFIRMED =
  "“Jaqueta” saiu desta lista. A exclusão pode ter sido concluída.";

const jacket = (status: "active" | "archived"): ProductReadModel => ({
  archivedAt: status === "archived" ? "2026-10-14T12:00:00.000Z" : null,
  categoryId: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  deletedAt: null,
  description: null,
  id: "0199c2d0-0000-7000-8000-000000000021",
  name: "Jaqueta",
  organizationId,
  status,
  updatedAt: "2026-10-14T12:00:00.000Z",
  version: 1,
});

const FAILURES = [
  ["sem resposta", () => new TypeError("Failed to fetch")],
  [
    "500",
    () =>
      Object.assign(new Error("500"), {
        code: "INTERNAL_SERVER_ERROR",
        status: 500,
      }),
  ],
  [
    "502",
    () => Object.assign(new Error("502"), { code: "BAD_GATEWAY", status: 502 }),
  ],
  [
    "504",
    () =>
      Object.assign(new Error("504"), {
        code: "GATEWAY_TIMEOUT",
        status: 504,
      }),
  ],
] as const;

const DELETE_FAILURES = [
  ...FAILURES,
  ["500 só com status", () => Object.assign(new Error("500"), { status: 500 })],
] as const;

let listed: ProductReadModel[] = [];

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

beforeEach(() => {
  listed = [];
  categoryList.mockImplementation(() => Promise.resolve({ categories: [] }));
  readPlan.mockImplementation(() => Promise.reject(new Error("no plan")));
  getVariants.mockImplementation(() => Promise.resolve({ variants: [] }));
  productList.mockImplementation(() => Promise.resolve({ products: listed }));
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe.each([
  { item: "Arquivar", mock: archive, name: "arquivar", status: "active" },
  { item: "Restaurar", mock: restore, name: "restaurar", status: "archived" },
] as const)("$name sem resposta ou com 5xx", (scenario) => {
  it.each(FAILURES)(
    "%s: diz que pode ter sido salva e relê a lista",
    async (_label, failure) => {
      const user = userEvent.setup();
      listed = [jacket(scenario.status)];
      scenario.mock.mockImplementation(() => Promise.reject(failure()));
      renderPage();

      await user.click(
        await screen.findByRole("button", { name: "Mais ações para Jaqueta" })
      );
      await user.click(
        await screen.findByRole("menuitem", { name: scenario.item })
      );

      expect(
        await screen.findByText(
          `${scenario.item} “Jaqueta”: ${CHANGE_FAULT_UNKNOWN}`
        )
      ).toBeTruthy();
      await waitFor(() =>
        expect(productList.mock.calls.length).toBeGreaterThanOrEqual(2)
      );
      expect(scenario.mock).toHaveBeenCalledTimes(1);
    }
  );
});

describe("editar com 500", () => {
  it("mantém o diálogo aberto com o que foi digitado, relê a lista e não reenvia", async () => {
    const user = userEvent.setup();
    listed = [jacket("active")];
    update.mockImplementation(() =>
      Promise.reject(
        Object.assign(new Error("500"), {
          code: "INTERNAL_SERVER_ERROR",
          status: 500,
        })
      )
    );
    renderPage();
    await user.click(
      await screen.findByRole("button", { name: "Editar Jaqueta" })
    );
    const name = await screen.findByRole("textbox", { name: NAME_FIELD });
    await user.clear(name);
    await user.type(name, "Casaco");
    const readsBefore = productList.mock.calls.length;

    await user.click(screen.getByRole("button", { name: "Salvar alterações" }));

    expect(await screen.findByText(CHANGE_FAULT_UNKNOWN)).toBeTruthy();
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(
      (screen.getByRole("textbox", { name: NAME_FIELD }) as HTMLInputElement)
        .value
    ).toBe("Casaco");
    await waitFor(() =>
      expect(productList.mock.calls.length).toBeGreaterThan(readsBefore)
    );
    expect(update).toHaveBeenCalledTimes(1);
  });
});

describe("excluir com 500, 502 e 504", () => {
  it.each(DELETE_FAILURES)(
    "%s com o produto fora da lista relida: diz que a exclusão pode ter sido concluída",
    async (_label, failure) => {
      const user = userEvent.setup();
      listed = [jacket("archived")];
      deleteCall.mockImplementation(() => {
        listed = [];
        return Promise.reject(failure());
      });
      renderPage();
      await user.click(await screen.findByRole("tab", { name: "Arquivados" }));
      await user.click(
        await screen.findByRole("button", { name: "Mais ações para Jaqueta" })
      );
      await user.click(
        await screen.findByRole("menuitem", { name: "Excluir…" })
      );
      await screen.findByRole("dialog");
      await user.type(
        await screen.findByLabelText("Digite o nome do produto para confirmar"),
        "Jaqueta"
      );
      await user.click(screen.getByRole("button", { name: "Excluir produto" }));

      expect(await screen.findByText(LEFT_UNCONFIRMED)).toBeTruthy();
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(deleteCall).toHaveBeenCalledTimes(1);
    }
  );

  it("500 com o produto ainda na lista: o diálogo diz que não foi confirmado", async () => {
    const user = userEvent.setup();
    listed = [jacket("archived")];
    deleteCall.mockImplementation(() =>
      Promise.reject(
        Object.assign(new Error("500"), {
          code: "INTERNAL_SERVER_ERROR",
          status: 500,
        })
      )
    );
    renderPage();
    await user.click(await screen.findByRole("tab", { name: "Arquivados" }));
    await user.click(
      await screen.findByRole("button", { name: "Mais ações para Jaqueta" })
    );
    await user.click(await screen.findByRole("menuitem", { name: "Excluir…" }));
    await user.type(
      await screen.findByLabelText("Digite o nome do produto para confirmar"),
      "Jaqueta"
    );
    await user.click(screen.getByRole("button", { name: "Excluir produto" }));

    expect(await screen.findByText(CHANGE_FAULT_UNKNOWN)).toBeTruthy();
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.queryByText(LEFT_UNCONFIRMED)).toBeNull();
  });
});

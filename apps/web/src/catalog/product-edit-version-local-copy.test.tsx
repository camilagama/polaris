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

const rows = vi.fn();
const update = vi.fn();

const organizationId = "org_1";
const jacket: ProductReadModel = {
  archivedAt: null,
  categoryId: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  deletedAt: null,
  description: null,
  id: "0199c2d0-0000-7000-8000-000000000071",
  name: "Jaqueta",
  organizationId,
  status: "active",
  updatedAt: "2026-10-14T12:00:00.000Z",
  version: 1,
};
const renamed: ProductReadModel = { ...jacket, name: "Casaco", version: 2 };
/** Comes before the other one by name, so it is the first row of the copy as read. */
const cap: ProductReadModel = {
  ...jacket,
  id: "0199c2d0-0000-7000-8000-000000000072",
  name: "Boné",
  version: 7,
};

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
        rows: (collection: string) => rows(collection),
        upsert: () => Promise.resolve(),
      },
    },
  }),
}));

// the list on screen never catches up: what the save knows of the other device comes from its own read of the copy
vi.mock("./use-products-data", () => ({
  useProductsData: () => ({
    categories: [],
    isLoading: false,
    loadError: null,
    products: [cap, jacket],
    refresh: () => Promise.resolve(true),
    syncStates: new Map(),
  }),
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
import { toLocalProductRow } from "./local-products";
import { ProductsPage } from "./products-page";

const NAME_FIELD = /Nome do produto/;
const CHANGED =
  "A categoria pode ter sido arquivada ou o produto mudou. Confira os dados e tente novamente.";

// the whole screen in a DOM is slow on a loaded machine
configure({ asyncUtilTimeout: 10_000 });

beforeEach(() => {
  window.history.replaceState(null, "", "/");
  window.localStorage.clear();
  window.sessionStorage.clear();
  rows.mockImplementation((collection: string) =>
    Promise.resolve(
      collection === "products" ? [cap, renamed].map(toLocalProductRow) : []
    )
  );
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("conflito ao salvar o segundo produto da cópia do aparelho", {
  timeout: 40_000,
}, () => {
  it("traz para o formulário os dados dele, e não os do primeiro", async () => {
    update
      .mockRejectedValueOnce(
        Object.assign(new Error("CONFLICT"), {
          code: "CONFLICT",
          data: { reason: "product_version_conflict" },
          defined: true,
        })
      )
      .mockResolvedValue({
        changed: false,
        product: renamed,
      });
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
    const user = userEvent.setup();
    await user.click(
      await screen.findByRole("button", { name: "Editar Jaqueta" })
    );
    const save = () =>
      user.click(screen.getByRole("button", { name: "Salvar alterações" }));

    await save();

    expect(await screen.findByText(CHANGED)).toBeTruthy();
    expect(
      screen.getByRole<HTMLInputElement>("textbox", { name: NAME_FIELD }).value
    ).toBe("Casaco");
    await save();
    await waitFor(() => expect(update).toHaveBeenCalledTimes(2));
    expect(update.mock.calls[1]?.[0]).toMatchObject({
      expectedVersion: 2,
      id: jacket.id,
      name: "Casaco",
    });
  });
});

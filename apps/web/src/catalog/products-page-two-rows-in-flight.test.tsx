// @vitest-environment happy-dom
import { ORPCError } from "@orpc/client";
import type { ProductReadModel } from "@polaris/contracts";
import {
  act,
  cleanup,
  configure,
  render,
  screen,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  archive: vi.fn(),
  list: vi.fn(),
  restore: vi.fn(),
}));

vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => null,
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    billing: { readPlan: () => Promise.reject(new Error("no plan")) },
    category: { list: () => Promise.resolve({ categories: [] }) },
    product: api,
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

function product(
  n: number,
  name: string,
  status: ProductReadModel["status"]
): ProductReadModel {
  return {
    archivedAt: status === "archived" ? "2026-10-14T12:00:00.000Z" : null,
    categoryId: null,
    createdAt: "2026-10-14T12:00:00.000Z",
    deletedAt: null,
    description: null,
    id: `0199c2d0-0000-7000-8000-00000000005${n}`,
    name,
    organizationId,
    status,
    updatedAt: "2026-10-14T12:00:00.000Z",
    variants: [{ listPrice: null, sku: null, values: [] }],
    version: 1,
  };
}

const jacket = product(1, "Jaqueta", "active");
const cap = product(2, "Boné", "active");
const oldJacket = product(3, "Casaco", "archived");
const oldCap = product(4, "Gorro", "archived");

/** Holds the next command of `mock` until the test answers it. */
function hold(mock: typeof api.archive, answered: ProductReadModel) {
  let resolve: (value: unknown) => void = () => undefined;
  let reject: (cause: unknown) => void = () => undefined;
  mock.mockReturnValueOnce(
    new Promise((onDone, onFail) => {
      resolve = onDone;
      reject = onFail;
    })
  );
  return {
    refuse: () =>
      act(() => {
        reject(new ORPCError("NOT_FOUND"));
        return Promise.resolve();
      }),
    succeed: () =>
      act(() => {
        resolve({ changed: true, product: answered });
        return Promise.resolve();
      }),
  };
}

async function renderPage() {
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
  await screen.findByRole("button", { name: "Mais ações para Jaqueta" });
  return userEvent.setup();
}

type User = ReturnType<typeof userEvent.setup>;

const menu = (of: ProductReadModel) =>
  screen.getByRole<HTMLButtonElement>("button", {
    name: `Mais ações para ${of.name}`,
  });
/** The whole row: what says "Arquivando…" is outside its button. */
const lineOf = (of: ProductReadModel) =>
  menu(of).closest<HTMLElement>("[data-product-id]")?.textContent ?? "";
const undo = () => screen.getByRole("button", { name: "Desfazer" });

function expectBusy(of: ProductReadModel, label: string) {
  expect(lineOf(of)).toContain(label);
  expect(menu(of).disabled).toBe(true);
}

function expectFree(of: ProductReadModel) {
  expect(lineOf(of)).not.toContain("Arquivando…");
  expect(lineOf(of)).not.toContain("Restaurando…");
  expect(menu(of).disabled).toBe(false);
}

async function rowAction(user: User, of: ProductReadModel, item: string) {
  await user.click(menu(of));
  await user.click(await screen.findByRole("menuitem", { name: item }));
}

configure({ asyncUtilTimeout: 10_000 });

beforeEach(() => {
  for (const mock of Object.values(api)) {
    mock.mockReset();
  }
  api.list.mockImplementation(({ status }: { status: string }) =>
    Promise.resolve({
      products: status === "archived" ? [oldJacket, oldCap] : [jacket, cap],
    })
  );
});

afterEach(cleanup);

const CASES = [
  {
    action: "archive" as const,
    first: jacket,
    item: "Arquivar",
    label: "Arquivando…",
    second: cap,
    tab: null,
  },
  {
    action: "restore" as const,
    first: oldJacket,
    item: "Restaurar",
    label: "Restaurando…",
    second: oldCap,
    tab: "Arquivados",
  },
];

describe.each(CASES)(
  "Produtos: duas ações de linha no ar ($item)",
  ({ action, first, item, label, second, tab }) => {
    async function startBoth() {
      const holds = [
        hold(api[action], first),
        hold(api[action], second),
      ] as const;
      const user = await renderPage();
      if (tab) {
        await user.click(screen.getByRole("tab", { name: tab }));
        await screen.findByRole("button", {
          name: `Mais ações para ${first.name}`,
        });
      }
      await rowAction(user, first, item);
      await rowAction(user, second, item);
      return holds;
    }

    it("as duas linhas têm o rótulo e o menu travado", async () => {
      await startBoth();

      expectBusy(first, label);
      expectBusy(second, label);
    }, 30_000);

    it.each(["succeed", "refuse"] as const)(
      "a primeira responde (%s) e só a linha dela destrava",
      async (answer) => {
        const [held] = await startBoth();

        await held[answer]();

        expectFree(first);
        expectBusy(second, label);
      },
      30_000
    );

    it.each(["succeed", "refuse"] as const)(
      "a segunda responde (%s) antes e só a linha dela destrava",
      async (answer) => {
        const [, held] = await startBoth();

        await held[answer]();

        expectFree(second);
        expectBusy(first, label);
      },
      30_000
    );
  }
);

describe("Produtos: Desfazer com outra ação no ar", () => {
  it("fica desligado até a última responder", async () => {
    const slow = hold(api.archive, jacket);
    const fast = hold(api.archive, { ...cap, status: "archived" });
    const user = await renderPage();
    await rowAction(user, jacket, "Arquivar");
    await rowAction(user, cap, "Arquivar");

    await fast.succeed();

    expect(undo().getAttribute("aria-disabled")).toBe("true");
    await user.click(undo());
    expect(api.restore).not.toHaveBeenCalled();

    await slow.refuse();

    expect(undo().getAttribute("aria-disabled")).toBeNull();
  }, 30_000);
});

// @vitest-environment happy-dom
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

const archive = vi.fn();
const syncNow = vi.fn();

const organizationId = "org_1";
const product = (n: number, name: string): ProductReadModel => ({
  archivedAt: null,
  categoryId: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  deletedAt: null,
  description: null,
  id: `0199c2d0-0000-7000-8000-00000000007${n}`,
  name,
  organizationId,
  status: "active",
  updatedAt: "2026-10-14T12:00:00.000Z",
  version: 1,
});
const products = [product(1, "Jaqueta"), product(2, "Camisa")];

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    billing: { readPlan: () => Promise.reject(new Error("no plan")) },
    product: { archive: (input: unknown) => archive(input) },
  },
}));

vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => ({
    dataVersion: 0,
    online: true,
    runtime: { syncNow: () => syncNow() },
    stores: {},
  }),
}));

vi.mock("./use-products-data", () => ({
  useProductsData: () => ({
    categories: [],
    isLoading: false,
    loadError: null,
    products,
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
import { ProductsPage } from "./products-page";

const MENU_OF_ANY_PRODUCT = /^Mais ações para /;
const asked = (name: string) =>
  `Arquivar “${name}”: O produto mudou em outro lugar. Atualize a lista e tente novamente.`;
const updated = (name: string) =>
  `Arquivar “${name}”: O produto mudou em outro lugar. A lista foi atualizada.`;

const conflict = () =>
  Object.assign(new Error("CONFLICT"), { code: "CONFLICT" });

/** The next archive, refused when the test says so. */
function holdArchive() {
  let reject: (cause: unknown) => void = () => undefined;
  archive.mockReturnValueOnce(
    new Promise((_resolve, onFail) => {
      reject = onFail;
    })
  );
  return () =>
    act(() => {
      reject(conflict());
      return Promise.resolve();
    });
}

/** The next reading of the list, finished when the test says so. */
function holdRead() {
  let resolve: () => void = () => undefined;
  syncNow.mockImplementationOnce(
    () =>
      new Promise<void>((done) => {
        resolve = done;
      })
  );
  return () =>
    act(() => {
      resolve();
      return Promise.resolve();
    });
}

async function archiveBoth() {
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
  const menus = () =>
    screen.findAllByRole("button", { name: MENU_OF_ANY_PRODUCT });
  const archiveByMenu = async (index: number) => {
    await user.click((await menus())[index] as HTMLElement);
    await user.click(await screen.findByRole("menuitem", { name: "Arquivar" }));
  };
  await archiveByMenu(0);
  await archiveByMenu(1);
}

configure({ asyncUtilTimeout: 10_000 });

beforeEach(() => {
  products[1] = product(2, "Camisa");
  archive.mockReset();
  syncNow.mockReset();
});

afterEach(cleanup);

describe("duas ações no ar, as duas recusadas por CONFLICT", {
  timeout: 30_000,
}, () => {
  it("a releitura da primeira troca a frase dela mesmo com a segunda ainda no ar", async () => {
    const refuseJacket = holdArchive();
    holdArchive();
    const readForJacket = holdRead();
    await archiveBoth();

    await refuseJacket();
    expect(screen.getByText(asked("Jaqueta"))).toBeTruthy();
    await readForJacket();

    expect(screen.getByText(updated("Jaqueta"))).toBeTruthy();
  });

  it("com dois produtos de mesmo nome, a releitura da primeira não troca a frase da segunda", async () => {
    products[1] = product(2, "Jaqueta");
    const refuseFirst = holdArchive();
    const refuseSecond = holdArchive();
    const readForFirst = holdRead();
    holdRead();
    await archiveBoth();
    await refuseFirst();
    await refuseSecond();

    await readForFirst();

    expect(screen.getByText(asked("Jaqueta"))).toBeTruthy();
  });

  it("a releitura da primeira não troca a frase da segunda", async () => {
    const refuseJacket = holdArchive();
    const refuseShirt = holdArchive();
    const readForJacket = holdRead();
    const readForShirt = holdRead();
    await archiveBoth();
    await refuseJacket();
    await refuseShirt();

    await readForJacket();
    expect(screen.getByText(asked("Camisa"))).toBeTruthy();

    await readForShirt();
    expect(screen.getByText(updated("Camisa"))).toBeTruthy();
  });
});

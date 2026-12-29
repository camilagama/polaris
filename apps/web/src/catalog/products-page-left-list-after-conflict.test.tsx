// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  list: vi.fn(),
  update: vi.fn(),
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
import { leaveForReturn } from "../lib/kept-for-return";
import { hasUnsentWork } from "../lib/unsent-work";
import { ProductsPage } from "./products-page";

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
/** The jacket as another device left it before archiving it. */
const changed: ProductReadModel = {
  ...jacket,
  description: "De couro",
  version: 2,
};

const UNSAVED =
  "“Jaqueta” mudou em outro aparelho e saiu desta lista. Suas alterações não foram salvas.";
const NAME_FIELD = /Nome do produto/;
const DESCRIPTION_FIELD = /Descrição/;

let catalog: ProductReadModel[] = [];

beforeEach(() => {
  catalog = [jacket, shirt];
  api.list.mockImplementation(() => Promise.resolve({ products: catalog }));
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

const field = (name: RegExp) =>
  screen.getByRole("textbox", { name }) as HTMLInputElement;

/**
 * Types a new name and saves; the send is refused with CONFLICT. `reads` are the list's next answers, in order: the
 * one that reads the product again after the refusal, then the list's own.
 */
async function saveRefused(...reads: ProductReadModel[][]) {
  const user = userEvent.setup();
  const view = renderPage();
  await user.click(
    await screen.findByRole("button", { name: "Editar Jaqueta" })
  );
  await screen.findByRole("dialog");
  await user.clear(field(NAME_FIELD));
  await user.type(field(NAME_FIELD), "Casaco");
  let refuse = (): void => undefined;
  api.update.mockReturnValueOnce(
    new Promise((_done, fail) => {
      refuse = () => fail({ code: "CONFLICT" });
    })
  );
  await user.click(screen.getByRole("button", { name: "Salvar alterações" }));
  await screen.findByRole("button", { name: "Salvando…" });
  api.list.mockClear();
  catalog = [shirt];
  for (const products of reads) {
    api.list.mockResolvedValueOnce({ products });
  }
  await act(async () => refuse());
  return { user, view };
}

async function expectLeftWithoutSaving() {
  const notice = await screen.findByText(UNSAVED);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await waitFor(() =>
    expect(notice.closest('[tabindex="-1"]')).toBe(document.activeElement)
  );
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.queryByRole("button", { name: "Editar Jaqueta" })).toBeNull();
  expect(screen.getByRole("button", { name: "Editar Camisa" })).toBeTruthy();
  expect(hasUnsentWork()).toBe(true);
  // one read of the product and one of the list
  expect(api.list).toHaveBeenCalledTimes(2);
}

/** The product comes back to the list (restored elsewhere) and the page reads it again, then it is reopened. */
async function reopenOnceBack(
  { user, view }: Awaited<ReturnType<typeof saveRefused>>,
  product: ProductReadModel
) {
  catalog = [product, shirt];
  act(() => leaveForReturn());
  view.unmount();
  renderPage();
  await user.click(
    await screen.findByRole("button", { name: "Editar Jaqueta" })
  );
  await screen.findByRole("dialog");
}

describe("envio recusado por CONFLICT de um produto que outro aparelho arquivou", () => {
  it("a releitura já não acha o produto: diz que saiu sem salvar e guarda o digitado", async () => {
    const page = await saveRefused([shirt], [shirt]);

    await expectLeftWithoutSaving();

    await reopenOnceBack(page, changed);
    expect(field(NAME_FIELD).value).toBe("Casaco");
  });

  it("a releitura ainda acha o produto e a lista já não: guarda o digitado com o que mudou lá", async () => {
    const page = await saveRefused([changed, shirt], [shirt]);

    await expectLeftWithoutSaving();

    await reopenOnceBack(page, changed);
    expect(field(NAME_FIELD).value).toBe("Casaco");
    expect(field(DESCRIPTION_FIELD).value).toBe("De couro");
  });
});

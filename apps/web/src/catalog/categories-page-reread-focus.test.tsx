// @vitest-environment happy-dom
import { ORPCError } from "@orpc/client";
import type { CategoryReadModel } from "@polaris/contracts";
import {
  act,
  cleanup,
  configure,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { CategoriesPage } from "./categories-page";

const api = vi.hoisted(() => ({ archive: vi.fn(), list: vi.fn() }));

vi.mock("../lib/orpc", () => ({ orpcClient: { category: api } }));
vi.mock("../lib/motion-level", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/motion-level")>()),
  useMotionLevel: () => "none" as const,
}));

function category(name: string, suffix: string): CategoryReadModel {
  return {
    archivedAt: null,
    createdAt: "2026-10-14T12:00:00.000Z",
    deletedAt: null,
    id: `0199c2d0-0000-7000-8000-0000000000${suffix}`,
    name,
    organizationId: "org_1",
    status: "active",
    updatedAt: "2026-10-14T12:00:00.000Z",
  };
}

const REFUSED = /Atualize a lista/;
const shirts = category("Camisetas", "41");
const caps = category("Bonés", "42");

const tab = (name: string) => screen.getByRole("tab", { name });

/** A click on the blank page: nothing holds the focus. */
function leaveEveryControl() {
  act(() => (document.activeElement as HTMLElement | null)?.blur());
  expect(document.activeElement).toBe(document.body);
}

/**
 * "Arquivar" from the row's menu, answered only once the menu closed, until what it ended with has the focus.
 */
async function archiveShirts(refusal: Error | null, said: RegExp | string) {
  let answer: () => void = () => undefined;
  api.archive.mockImplementation(
    () =>
      new Promise((resolve, reject) => {
        answer = () =>
          refusal
            ? reject(refusal)
            : resolve({
                category: { ...shirts, status: "archived" },
                changed: true,
              });
      })
  );
  render(
    <StaticOrganizationProvider
      organization={{
        id: "org_1",
        name: "Loja do teste",
        role: "owner",
        timezone: "America/Sao_Paulo",
      }}
    >
      <CategoriesPage />
    </StaticOrganizationProvider>
  );
  const user = userEvent.setup();
  await user.click(
    await screen.findByRole("button", { name: "Mais ações para Camisetas" })
  );
  await user.click(await screen.findByRole("menuitem", { name: "Arquivar" }));
  await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  await act(async () => answer());
  const message = await screen.findByText(said);
  await waitFor(() =>
    expect(document.activeElement?.contains(message)).toBe(true)
  );
  await screen.findByRole("button", { name: "Mais ações para Bonés" });
  return user;
}

/** The person leaves the list, changes the filter, clicks on the blank page, and the read fails. */
async function failTheReadOfArchivedAwayFromTheList(
  user: ReturnType<typeof userEvent.setup>
) {
  leaveEveryControl();
  let fail: () => void = () => undefined;
  api.list.mockImplementationOnce(
    () =>
      new Promise((_, reject) => {
        fail = () => reject(new ORPCError("BAD_REQUEST", { status: 400 }));
      })
  );
  await user.click(tab("Arquivadas"));
  expect(document.activeElement).toBe(tab("Arquivadas"));
  leaveEveryControl();
  await act(async () => fail());
  await screen.findByRole("button", { name: "Tentar novamente" });
}

// the whole screen in a DOM is slow on a loaded machine
configure({ asyncUtilTimeout: 10_000 });

beforeEach(() => {
  api.archive.mockReset();
  api.list.mockReset();
  api.list.mockResolvedValue({ categories: [shirts, caps] });
});

afterEach(cleanup);

describe("Categorias: a ação na linha não deixa a marca do foco", {
  timeout: 30_000,
}, () => {
  it("arquivada a categoria, uma falha posterior não move o foco de quem não voltou à lista", async () => {
    const user = await archiveShirts(null, "Categoria “Camisetas” arquivada.");

    await failTheReadOfArchivedAwayFromTheList(user);

    expect(document.activeElement).toBe(document.body);
  });

  it("recusado o arquivar, uma falha posterior não move o foco de quem não voltou à lista", async () => {
    const user = await archiveShirts(
      new ORPCError("CONFLICT", { status: 409 }),
      REFUSED
    );

    await failTheReadOfArchivedAwayFromTheList(user);

    expect(document.activeElement).toBe(document.body);
  });
});

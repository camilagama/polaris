// @vitest-environment happy-dom
import { ORPCError } from "@orpc/client";
import type { CategoryReadModel } from "@polaris/contracts";
import {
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

const api = vi.hoisted(() => ({
  list: vi.fn(),
  rename: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({ orpcClient: { category: api } }));
vi.mock("../lib/motion-level", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/motion-level")>()),
  useMotionLevel: () => "none" as const,
}));
vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionOnline: () => true,
}));

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};

const CATEGORY: CategoryReadModel = {
  archivedAt: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  deletedAt: null,
  id: "0199c2d0-0000-7000-8000-000000000041",
  name: "Camisetas",
  organizationId: ORGANIZATION.id,
  status: "active",
  updatedAt: "2026-10-14T12:00:00.000Z",
};

const field = () =>
  screen.getByRole<HTMLInputElement>("textbox", { name: "Nome da categoria" });

type User = ReturnType<typeof userEvent.setup>;

async function openRename(user: User) {
  await user.click(
    await screen.findByRole("button", { name: "Mais ações para Camisetas" })
  );
  await user.click(await screen.findByRole("menuitem", { name: "Renomear" }));
  await screen.findByRole("dialog", { name: "Renomear categoria" });
}

async function save(user: User, name?: string) {
  if (name !== undefined) {
    await user.clear(field());
    await user.type(field(), name);
  }
  await user.click(screen.getByRole("button", { name: "Salvar alterações" }));
}

const closed = () =>
  waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

// the whole screen in a DOM is slow on a loaded machine
configure({ asyncUtilTimeout: 10_000 });

beforeEach(() => {
  api.list.mockReset();
  api.rename.mockReset();
  api.list.mockResolvedValue({ categories: [CATEGORY] });
});

afterEach(cleanup);

describe("renomear de novo depois de um envio sem resposta que não gravou", {
  timeout: 30_000,
}, () => {
  it("diz 'Nada mudou.', fecha, relê e volta a não enviar o mesmo nome", async () => {
    api.rename.mockRejectedValueOnce(new ORPCError("SERVICE_UNAVAILABLE"));
    api.rename.mockResolvedValueOnce({ category: CATEGORY, changed: false });
    render(
      <StaticOrganizationProvider organization={ORGANIZATION}>
        <CategoriesPage />
      </StaticOrganizationProvider>
    );
    const user = userEvent.setup();
    await openRename(user);
    await save(user, "Blusas");
    await screen.findByText(
      "A alteração não foi confirmada. Pode ter sido salva: confira antes de repetir."
    );
    const readsBefore = api.list.mock.calls.length;

    await save(user, "Camisetas");

    await closed();
    expect(await screen.findByText("Nada mudou.")).toBeTruthy();
    expect(screen.queryByText("Categoria “Camisetas” renomeada.")).toBeNull();
    await waitFor(() =>
      expect(api.list.mock.calls.length).toBe(readsBefore + 1)
    );

    await openRename(user);
    await save(user);
    await closed();
    expect(api.rename).toHaveBeenCalledTimes(2);
  });
});

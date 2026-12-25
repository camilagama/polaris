// @vitest-environment happy-dom
import type { CategoryReadModel } from "@polaris/contracts";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { hasUnsentWork } from "../lib/unsent-work";
import { CategoriesPage } from "./categories-page";

const api = vi.hoisted(() => ({
  create: vi.fn(),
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
const bolsas: CategoryReadModel = {
  archivedAt: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  deletedAt: null,
  id: "0199c2d0-0000-7000-8000-000000000041",
  name: "Bolsas",
  organizationId: ORGANIZATION.id,
  status: "active",
  updatedAt: "2026-10-14T12:00:00.000Z",
};

type User = ReturnType<typeof userEvent.setup>;

async function renderPage() {
  render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <CategoriesPage />
    </StaticOrganizationProvider>
  );
  await screen.findByRole("button", { name: "Mais ações para Bolsas" });
  return userEvent.setup();
}

const field = () =>
  screen.getByRole<HTMLInputElement>("textbox", { name: "Nome da categoria" });

async function openNew(user: User) {
  await user.click(screen.getByRole("button", { name: "Nova categoria" }));
  await screen.findByRole("dialog", { name: "Nova categoria" });
}

async function openRename(user: User) {
  await user.click(
    await screen.findByRole("button", { name: "Mais ações para Bolsas" })
  );
  await user.click(await screen.findByRole("menuitem", { name: "Renomear" }));
  await screen.findByRole("dialog", { name: "Renomear categoria" });
}

const closed = () =>
  waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

async function pressEscape(user: User) {
  await user.keyboard("{Escape}");
  await closed();
}

async function leave(user: User, button: string) {
  await user.click(screen.getByRole("button", { name: button }));
  await closed();
}

beforeEach(() => {
  for (const mock of Object.values(api)) {
    mock.mockReset();
  }
  api.list.mockResolvedValue({ categories: [bolsas] });
  api.create.mockImplementation(({ name }: { name: string }) =>
    Promise.resolve({ ...bolsas, name })
  );
  api.rename.mockImplementation(({ name }: { name: string }) =>
    Promise.resolve({ category: { ...bolsas, name }, changed: true })
  );
});

afterEach(cleanup);

describe('o rascunho de "Nova categoria" e o de "Renomear"', () => {
  it.each(["Fechar", "Cancelar", "Salvar alterações"])(
    'o novo volta, e segura a troca de tela, depois de "Renomear" e "%s"',
    async (way) => {
      const user = await renderPage();
      await openNew(user);
      await user.type(field(), "Cintos");
      await pressEscape(user);

      await openRename(user);
      await leave(user, way);

      await waitFor(() => expect(hasUnsentWork()).toBe(true));
      await openNew(user);
      expect(field().value).toBe("Cintos");
    }
  );

  it.each(["Cancelar", "Adicionar categoria"])(
    'o de renomear continua, e segura a troca de tela, depois de "%s" no novo',
    async (way) => {
      const user = await renderPage();
      await openRename(user);
      await user.type(field(), " de couro");
      await pressEscape(user);

      await openNew(user);
      await user.type(field(), "Cintos");
      await leave(user, way);

      await waitFor(() => expect(hasUnsentWork()).toBe(true));
      await openRename(user);
      expect(field().value).toBe("Bolsas de couro");
    }
  );

  it('"Cancelar" nos dois solta a troca de tela', async () => {
    const user = await renderPage();
    await openNew(user);
    await user.type(field(), "Cintos");
    await pressEscape(user);
    await openRename(user);
    await user.type(field(), " de couro");
    await pressEscape(user);

    await openNew(user);
    await leave(user, "Cancelar");
    expect(hasUnsentWork()).toBe(true);
    await openRename(user);
    await leave(user, "Cancelar");

    await waitFor(() => expect(hasUnsentWork()).toBe(false));
  });
});

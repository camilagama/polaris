// @vitest-environment happy-dom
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
  archive: vi.fn(),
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

const shirts: CategoryReadModel = {
  archivedAt: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  deletedAt: null,
  id: "0199c2d0-0000-7000-8000-000000000041",
  name: "Camisetas",
  organizationId: "org_1",
  status: "active",
  updatedAt: "2026-10-14T12:00:00.000Z",
};

const caps: CategoryReadModel = {
  ...shirts,
  id: "0199c2d0-0000-7000-8000-000000000042",
  name: "Bonés",
};

const never = () => new Promise<never>(() => undefined);

async function renderPage() {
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
  await screen.findByRole("button", { name: "Mais ações para Camisetas" });
  return userEvent.setup();
}

const button = (name: string) =>
  screen.getByRole<HTMLButtonElement>("button", { name });

const field = () =>
  screen.getByRole<HTMLInputElement>("textbox", { name: "Nome da categoria" });

async function rowAction(
  user: ReturnType<typeof userEvent.setup>,
  category: string,
  item: string
) {
  await user.click(button(`Mais ações para ${category}`));
  await user.click(await screen.findByRole("menuitem", { name: item }));
}

// the whole screen in a DOM is slow on a loaded machine
configure({ asyncUtilTimeout: 10_000 });

beforeEach(() => {
  for (const mock of Object.values(api)) {
    mock.mockReset();
  }
  api.list.mockResolvedValue({ categories: [shirts, caps] });
});

afterEach(cleanup);

describe("o diálogo de categoria", { timeout: 30_000 }, () => {
  it("enviar sem nome pelo botão devolve o foco ao campo", async () => {
    const user = await renderPage();
    await user.click(button("Nova categoria"));
    await screen.findByRole("dialog", { name: "Nova categoria" });
    // the dialog gives the field its first focus a frame later: only after it can the focus be seen coming back
    await waitFor(() => expect(document.activeElement).toBe(field()));

    await user.click(button("Adicionar categoria"));

    await screen.findByText("Informe o nome da categoria.");
    await waitFor(() => expect(document.activeElement).toBe(field()));
    expect(api.create).not.toHaveBeenCalled();
  });

  it("aberto enquanto outra categoria é arquivada, não diz 'Salvando…'", async () => {
    api.archive.mockImplementation(never);
    const user = await renderPage();
    await rowAction(user, "Camisetas", "Arquivar");

    await rowAction(user, "Bonés", "Renomear");
    await screen.findByRole("dialog", { name: "Renomear categoria" });

    expect(button("Salvar alterações").disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Salvando…" })).toBeNull();
  });
});

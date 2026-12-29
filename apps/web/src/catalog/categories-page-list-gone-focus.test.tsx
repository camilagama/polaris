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

const NAME_FIELD = /^Nome da categoria/;
const shirts = category("Camisetas", "41");
const caps = category("Bonés", "42");

/** The box defers its focus by a macrotask: an assertion made before it runs proves nothing. */
const settle = () =>
  act(() => new Promise<void>((resolve) => window.setTimeout(resolve, 0)));

const button = (name: string) =>
  screen.getByRole<HTMLButtonElement>("button", { name });

const boxOfCaps = () =>
  screen.getByRole("group", { name: "Confirmar exclusão de Bonés" });

const title = () => screen.getByRole("heading", { name: "Categorias" });

/**
 * The person asks to delete one row while another is being archived, and is in that box again when the list read after
 * the archive is still on its way. Returns how that read fails.
 */
async function readingWithTheDeleteBoxOpen() {
  let archived: () => void = () => undefined;
  api.archive.mockImplementation(
    () =>
      new Promise((resolve) => {
        archived = () =>
          resolve({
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
  await user.click(button("Mais ações para Bonés"));
  await user.click(await screen.findByRole("menuitem", { name: "Excluir…" }));
  await waitFor(() => expect(document.activeElement).toBe(boxOfCaps()));

  let failRead: () => void = () => undefined;
  api.list.mockImplementationOnce(
    () =>
      new Promise((_, reject) => {
        failRead = () => reject(new ORPCError("BAD_REQUEST", { status: 400 }));
      })
  );
  await act(async () => archived());
  await settle();
  // the result of the archive took the focus to the top: the person goes back to the box
  act(() => boxOfCaps().focus());

  const fail = async () => {
    await act(async () => failRead());
    await screen.findByRole("button", { name: "Tentar novamente" });
    await settle();
  };
  return { fail, failRead: () => failRead(), user };
}

// the whole screen in a DOM is slow on a loaded machine
configure({ asyncUtilTimeout: 10_000 });

beforeEach(() => {
  api.archive.mockReset();
  api.list.mockReset();
  api.list.mockResolvedValue({ categories: [shirts, caps] });
});

afterEach(cleanup);

describe("Categorias: o foco quando a lista sai por falha de leitura", {
  timeout: 30_000,
}, () => {
  it("vai da caixa de excluir para o título", async () => {
    const { fail } = await readingWithTheDeleteBoxOpen();
    expect(document.activeElement).toBe(boxOfCaps());

    await fail();

    expect(document.activeElement).toBe(title());
  });

  it("volta ao título depois de 'Tentar novamente' que dá certo", async () => {
    const { fail, user } = await readingWithTheDeleteBoxOpen();
    await fail();
    expect(document.activeElement).toBe(title());

    await user.click(button("Tentar novamente"));
    await waitFor(() => expect(boxOfCaps()).toBeTruthy());
    await settle();

    expect(document.activeElement).toBe(title());
  });

  it("não se move se a pessoa já está fora da lista", async () => {
    const { fail } = await readingWithTheDeleteBoxOpen();
    act(() => button("Nova categoria").focus());

    await fail();

    expect(document.activeElement).toBe(button("Nova categoria"));
  });

  it("não se move se a pessoa está em uma janela aberta", async () => {
    const { failRead, user } = await readingWithTheDeleteBoxOpen();
    await user.click(button("Nova categoria"));
    const field = await screen.findByRole("textbox", {
      name: NAME_FIELD,
    });
    await waitFor(() => expect(document.activeElement).toBe(field));

    await act(async () => failRead());
    // the open dialog takes the page out of the accessibility tree
    await screen.findByRole("button", {
      hidden: true,
      name: "Tentar novamente",
    });
    await settle();

    expect(document.activeElement).toBe(field);
  });

  it("não se move se a pessoa saiu da lista sem ir a outro controle", async () => {
    const { fail } = await readingWithTheDeleteBoxOpen();
    act(() => boxOfCaps().blur());

    await fail();

    expect(document.activeElement).toBe(document.body);
  });
});

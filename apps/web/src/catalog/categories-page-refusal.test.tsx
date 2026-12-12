// @vitest-environment happy-dom

import { ORPCError } from "@orpc/client";
import type { CategoryReadModel } from "@polaris/contracts";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const list = vi.fn();
const archive = vi.fn();
const rename = vi.fn();
const remove = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    category: {
      archive: (input: unknown) => archive(input),
      delete: (input: unknown) => remove(input),
      list: (input: unknown, options?: unknown) => list(input, options),
      rename: (input: unknown) => rename(input),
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

import { StaticOrganizationProvider } from "../lib/current-organization";
import { CategoriesPage } from "./categories-page";

const GONE_FIRST_SENTENCE = "Esta categoria foi excluída em outro lugar.";
const NOT_FOUND_FIRST_SENTENCE = "A categoria não existe mais nesta loja.";
const LIST_REFRESHED = "A lista foi atualizada.";

function category(name: string): CategoryReadModel {
  return {
    archivedAt: null,
    createdAt: "2026-10-14T12:00:00.000Z",
    deletedAt: null,
    id: "0199c2d0-0000-7000-8000-000000000041",
    name,
    organizationId: "org_1",
    status: "active",
    updatedAt: "2026-10-14T12:00:00.000Z",
  };
}

function refuse(code: string, reason?: string) {
  return reason === undefined
    ? new ORPCError(code)
    : new ORPCError(code, { data: { reason } });
}

function renderPage() {
  return render(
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
}

async function openRowMenu(
  user: ReturnType<typeof userEvent.setup>,
  item: string
) {
  await user.click(
    await screen.findByRole("button", { name: "Mais ações para Camisetas" })
  );
  await user.click(await screen.findByRole("menuitem", { name: item }));
}

describe("the refusal of a category that is gone, when the list cannot be read again", () => {
  beforeEach(() => {
    list
      .mockResolvedValueOnce({ categories: [category("Camisetas")] })
      .mockRejectedValue(refuse("FORBIDDEN"));
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("archiving says only that the category was deleted elsewhere", async () => {
    const user = userEvent.setup();
    archive.mockRejectedValue(
      refuse("CONFLICT", "category_lifecycle_conflict")
    );
    renderPage();
    await openRowMenu(user, "Arquivar");

    expect(await screen.findByText(GONE_FIRST_SENTENCE)).toBeTruthy();
    expect(
      await screen.findByText(
        "Sua conta não tem acesso a esta loja ou a esta ação."
      )
    ).toBeTruthy();
    expect(screen.queryByText(new RegExp(LIST_REFRESHED))).toBeNull();
    expect(list).toHaveBeenCalledTimes(2);
  });

  it("deleting a category that no longer exists says only that, without the list sentence", async () => {
    const user = userEvent.setup();
    remove.mockRejectedValue(refuse("NOT_FOUND"));
    renderPage();
    await openRowMenu(user, "Excluir…");
    await user.click(
      await screen.findByRole("button", { name: "Excluir categoria" })
    );

    expect(await screen.findByText(NOT_FOUND_FIRST_SENTENCE)).toBeTruthy();
    expect(screen.queryByText(new RegExp(LIST_REFRESHED))).toBeNull();
  });

  it("renaming keeps the dialog open with only the first sentence", async () => {
    const user = userEvent.setup();
    rename.mockRejectedValue(refuse("CONFLICT", "category_deleted"));
    renderPage();
    await openRowMenu(user, "Renomear");
    const dialog = await screen.findByRole("dialog", {
      name: "Renomear categoria",
    });
    const field = within(dialog).getByRole("textbox", {
      name: "Nome da categoria",
    });
    await user.clear(field);
    await user.type(field, "Blusas");
    await user.click(
      within(dialog).getByRole("button", { name: "Salvar alterações" })
    );

    expect(await within(dialog).findByText(GONE_FIRST_SENTENCE)).toBeTruthy();
    expect(screen.queryByText(new RegExp(LIST_REFRESHED))).toBeNull();
  });
});

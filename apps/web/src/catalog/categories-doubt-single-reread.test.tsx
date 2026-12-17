// @vitest-environment happy-dom

import { ORPCError } from "@orpc/client";
import type { CategoryReadModel } from "@polaris/contracts";
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const list = vi.fn();
const create = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    category: {
      create: (input: unknown) => create(input),
      list: (input: unknown, options?: unknown) => list(input, options),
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
import { CHANGE_FAULT_UNKNOWN } from "../lib/rpc-error";
import { CategoriesPage } from "./categories-page";

const NEW_CATEGORY_BUTTON = /Nova categoria/;
const ADD_CATEGORY_BUTTON = /Adicionar/;
const NEW_NAME = "Blusas";

function category(name: string, index: number): CategoryReadModel {
  return {
    archivedAt: null,
    createdAt: "2026-10-14T12:00:00.000Z",
    deletedAt: null,
    id: `0199c2d0-0000-7000-8000-00000000004${index}`,
    name,
    organizationId: "org_1",
    status: "active",
    updatedAt: "2026-10-14T12:00:00.000Z",
  };
}

describe("criar categoria em dúvida lê a lista uma vez só", () => {
  beforeEach(() => {
    list
      .mockResolvedValueOnce({ categories: [category("Camisetas", 1)] })
      .mockResolvedValue({
        categories: [category("Camisetas", 1), category(NEW_NAME, 2)],
      });
    create.mockRejectedValue(new ORPCError("BAD_GATEWAY", { status: 502 }));
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    list.mockReset();
    create.mockReset();
  });

  it("com 502: a releitura termina com o nome novo na lista, e só então há 2 leituras e 1 envio", async () => {
    const user = userEvent.setup();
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
    await user.click(
      await screen.findByRole("button", { name: NEW_CATEGORY_BUTTON })
    );
    const dialog = await screen.findByRole("dialog");
    await user.type(
      within(dialog).getByRole("textbox", { name: "Nome da categoria" }),
      NEW_NAME
    );
    await user.click(
      within(dialog).getByRole("button", { name: ADD_CATEGORY_BUTTON })
    );

    expect(await within(dialog).findByText(CHANGE_FAULT_UNKNOWN)).toBeTruthy();
    await waitFor(() =>
      expect(
        screen.getByRole("button", {
          hidden: true,
          name: `Mais ações para ${NEW_NAME}`,
        })
      ).toBeTruthy()
    );

    expect(list).toHaveBeenCalledTimes(2);
    expect(create).toHaveBeenCalledTimes(1);
  });
});

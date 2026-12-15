// @vitest-environment happy-dom

import { ORPCError } from "@orpc/client";
import type { CategoryReadModel } from "@polaris/contracts";
import {
  act,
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
const archive = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    category: {
      archive: (input: unknown) => archive(input),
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
import { CategoriesPage } from "./categories-page";

const NOT_FOUND_FIRST_SENTENCE = "A categoria não existe mais nesta loja.";
const LIST_REFRESHED = "A lista foi atualizada.";
const LOAD_FAILED = "Sua conta não tem acesso a esta loja ou a esta ação.";

type User = ReturnType<typeof userEvent.setup>;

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

const shirts = category("Camisetas", "41");
const blouses = category("Blusas", "42");
const hats = category("Chapéus", "43");

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, reject, resolve };
}

function organization(id: string) {
  return {
    id,
    name: "Loja do teste",
    role: "owner" as const,
    timezone: "America/Sao_Paulo",
  };
}

function page(id: string) {
  return (
    <StaticOrganizationProvider organization={organization(id)}>
      <CategoriesPage />
    </StaticOrganizationProvider>
  );
}

const MICROTASK_TICKS = 20;

async function settle(change: () => void) {
  await act(async () => {
    change();
    await Array.from({ length: MICROTASK_TICKS }).reduce<Promise<void>>(
      (chain) => chain.then(() => undefined),
      Promise.resolve()
    );
  });
}

function skeleton(container: HTMLElement) {
  return container.querySelector('[data-slot="category-row-skeleton"]');
}

async function saveNewCategory(user: User) {
  await user.click(screen.getByRole("button", { name: "Nova categoria" }));
  const dialog = await screen.findByRole("dialog", { name: "Nova categoria" });
  await user.type(
    within(dialog).getByRole("textbox", { name: "Nome da categoria" }),
    "Chapéus"
  );
  await user.click(
    within(dialog).getByRole("button", { name: "Adicionar categoria" })
  );
}

async function archiveShirts(user: User) {
  await user.click(
    await screen.findByRole("button", { name: "Mais ações para Camisetas" })
  );
  await user.click(await screen.findByRole("menuitem", { name: "Arquivar" }));
}

/**
 * The person saves a category (the list starts being read again with the rows on the screen) and archives one that
 * was deleted elsewhere (its refusal reads the list too): two reads of the same list run together.
 */
async function startOverlappingReads() {
  const user = userEvent.setup();
  const rereadAfterSave = deferred<{ categories: CategoryReadModel[] }>();
  const rereadOfRefusal = deferred<{ categories: CategoryReadModel[] }>();
  list
    .mockResolvedValueOnce({ categories: [shirts, blouses] })
    .mockReturnValueOnce(rereadAfterSave.promise)
    .mockReturnValueOnce(rereadOfRefusal.promise);
  create.mockResolvedValue(hats);
  archive.mockRejectedValue(new ORPCError("NOT_FOUND"));
  const view = render(page("org_1"));
  await screen.findByText("Camisetas");
  await saveNewCategory(user);
  await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
  await archiveShirts(user);
  await waitFor(() => expect(list).toHaveBeenCalledTimes(3));
  return { rereadAfterSave, rereadOfRefusal, user, view };
}

beforeEach(() => {
  list.mockReset();
  create.mockReset();
  archive.mockReset();
});

afterEach(cleanup);

describe("the reread of the effect and the reread of a refusal, run together", () => {
  it("the older answer, arriving last, does not bring back the category that was deleted", async () => {
    const { rereadAfterSave, rereadOfRefusal } = await startOverlappingReads();

    await settle(() => {
      rereadOfRefusal.resolve({ categories: [blouses, hats] });
    });
    expect(await screen.findByText(new RegExp(LIST_REFRESHED))).toBeTruthy();
    expect(screen.queryByText("Camisetas")).toBeNull();

    await settle(() => {
      rereadAfterSave.resolve({ categories: [shirts, blouses, hats] });
    });

    expect(screen.queryByText("Camisetas")).toBeNull();
    expect(screen.getByText("Blusas")).toBeTruthy();
    expect(screen.getByText("Chapéus")).toBeTruthy();
    expect(screen.getByText(new RegExp(NOT_FOUND_FIRST_SENTENCE))).toBeTruthy();
  });

  it("the older answer, failing last, leaves the list and shows no load error", async () => {
    const { rereadAfterSave, rereadOfRefusal } = await startOverlappingReads();

    await settle(() => {
      rereadOfRefusal.resolve({ categories: [blouses, hats] });
    });
    await screen.findByText(new RegExp(LIST_REFRESHED));
    await settle(() => {
      rereadAfterSave.reject(new ORPCError("FORBIDDEN"));
    });

    expect(screen.queryByText(LOAD_FAILED)).toBeNull();
    expect(screen.queryByText("Camisetas")).toBeNull();
    expect(screen.getByText("Blusas")).toBeTruthy();
    expect(screen.getByText("Chapéus")).toBeTruthy();
  });

  it("the older answer, arriving first, waits for the newer one and does not write", async () => {
    const { rereadAfterSave, rereadOfRefusal } = await startOverlappingReads();

    await settle(() => {
      rereadAfterSave.resolve({ categories: [shirts, blouses, hats] });
    });
    expect(screen.queryByText(new RegExp(LIST_REFRESHED))).toBeNull();
    expect(screen.queryByText("Chapéus")).toBeNull();
    expect(
      screen
        .getByRole("button", { name: "Mais ações para Camisetas" })
        .hasAttribute("disabled")
    ).toBe(true);

    await settle(() => {
      rereadOfRefusal.resolve({ categories: [blouses, hats] });
    });

    expect(await screen.findByText(new RegExp(LIST_REFRESHED))).toBeTruthy();
    expect(screen.queryByText("Camisetas")).toBeNull();
  });
});

describe("a refusal reread that a newer read of the list overtakes", () => {
  async function startRefusalThenOrganizationChange() {
    const user = userEvent.setup();
    const rereadOfRefusal = deferred<{ categories: CategoryReadModel[] }>();
    const newerRead = deferred<{ categories: CategoryReadModel[] }>();
    list
      .mockResolvedValueOnce({ categories: [shirts, blouses] })
      .mockReturnValueOnce(rereadOfRefusal.promise)
      .mockReturnValueOnce(newerRead.promise);
    archive.mockRejectedValue(new ORPCError("NOT_FOUND"));
    const view = render(page("org_1"));
    await screen.findByText("Camisetas");
    await archiveShirts(user);
    await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
    view.rerender(page("org_2"));
    await waitFor(() => expect(list).toHaveBeenCalledTimes(3));
    return { newerRead, rereadOfRefusal };
  }

  it("the newer read fails: the refusal does not say that the list was updated", async () => {
    const { newerRead, rereadOfRefusal } =
      await startRefusalThenOrganizationChange();

    await settle(() => {
      rereadOfRefusal.resolve({ categories: [blouses] });
      newerRead.reject(new ORPCError("FORBIDDEN"));
    });

    expect(await screen.findByText(NOT_FOUND_FIRST_SENTENCE)).toBeTruthy();
    expect(screen.queryByText(new RegExp(LIST_REFRESHED))).toBeNull();
  });

  it("the newer read succeeds: the refusal says it, the same as before", async () => {
    const { newerRead, rereadOfRefusal } =
      await startRefusalThenOrganizationChange();

    await settle(() => {
      rereadOfRefusal.resolve({ categories: [blouses] });
      newerRead.resolve({ categories: [hats] });
    });

    expect(await screen.findByText(new RegExp(LIST_REFRESHED))).toBeTruthy();
    expect(screen.getByText("Chapéus")).toBeTruthy();
  });
});

describe("the opening read that a newer read overtakes", () => {
  async function startOpeningThenNewer() {
    const opening = deferred<{ categories: CategoryReadModel[] }>();
    const newer = deferred<{ categories: CategoryReadModel[] }>();
    list
      .mockReturnValueOnce(opening.promise)
      .mockReturnValueOnce(newer.promise);
    const view = render(page("org_1"));
    await waitFor(() => expect(list).toHaveBeenCalledTimes(1));
    expect(skeleton(view.container)).not.toBeNull();
    view.rerender(page("org_2"));
    await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
    return { newer, opening, view };
  }

  it("the screen leaves the loading state when the read that counts ends, whatever the old one does later", async () => {
    const { newer, opening, view } = await startOpeningThenNewer();

    await settle(() => {
      newer.resolve({ categories: [hats] });
    });
    expect(await screen.findByText("Chapéus")).toBeTruthy();
    expect(skeleton(view.container)).toBeNull();

    await settle(() => {
      opening.resolve({ categories: [shirts] });
    });
    expect(screen.queryByText("Camisetas")).toBeNull();
    expect(screen.getByText("Chapéus")).toBeTruthy();
    expect(skeleton(view.container)).toBeNull();
  });

  it("the newer read ends first with an error: the old one, arriving later, does not clear it", async () => {
    const { newer, opening, view } = await startOpeningThenNewer();

    await settle(() => {
      newer.reject(new ORPCError("FORBIDDEN"));
    });
    expect(await screen.findByText(LOAD_FAILED)).toBeTruthy();
    expect(skeleton(view.container)).toBeNull();

    await settle(() => {
      opening.resolve({ categories: [shirts] });
    });
    expect(screen.getByText(LOAD_FAILED)).toBeTruthy();
    expect(screen.queryByText("Camisetas")).toBeNull();
  });

  it("the old read ends first: the screen keeps waiting for the newer one", async () => {
    const { newer, opening, view } = await startOpeningThenNewer();

    await settle(() => {
      opening.resolve({ categories: [shirts] });
    });
    expect(screen.queryByText("Camisetas")).toBeNull();
    expect(skeleton(view.container)).not.toBeNull();

    await settle(() => {
      newer.resolve({ categories: [hats] });
    });
    expect(await screen.findByText("Chapéus")).toBeTruthy();
    expect(skeleton(view.container)).toBeNull();
  });
});

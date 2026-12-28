// @vitest-environment happy-dom

import { ORPCError } from "@orpc/client";
import type { CategoryReadModel } from "@polaris/contracts";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const list = vi.fn();
const remove = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    category: {
      delete: (input: unknown) => remove(input),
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

import { NoWorkerAnswerError } from "../lib/connection";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { CategoriesPage } from "./categories-page";

const CONFIRM = { name: "Excluir categoria" };
const CONFIRM_BOX = { name: "Confirmar exclusão de Camisetas" };
const ROW_MENU = { name: "Mais ações para Camisetas" };
const IN_USE =
  "“Camisetas” não pode ser excluída: há produtos nela, e os excluídos também contam. Se não der para trocar a categoria deles, deixe-a arquivada.";

function category(name: string, suffix = "41"): CategoryReadModel {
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

type User = ReturnType<typeof userEvent.setup>;

async function askToDelete(user: User, name = "Camisetas") {
  await user.click(
    await screen.findByRole("button", { name: `Mais ações para ${name}` })
  );
  await user.click(await screen.findByRole("menuitem", { name: "Excluir…" }));
}

async function confirmDelete(user: User) {
  await askToDelete(user);
  await user.click(await screen.findByRole("button", CONFIRM));
}

async function noticeHasFocus(sentence: string) {
  const notice = await screen.findByRole("group", { name: sentence });
  await waitFor(() => expect(document.activeElement).toBe(notice));
}

beforeEach(() => {
  list.mockImplementation(() =>
    Promise.resolve({ categories: [category("Camisetas")] })
  );
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("a removal the server refuses for good", () => {
  it("of a category in use closes the confirmation, names the category and takes the focus to the notice", async () => {
    const user = userEvent.setup();
    remove.mockRejectedValue(refuse("CONFLICT", "category_in_use"));
    renderPage();
    await confirmDelete(user);

    await noticeHasFocus(IN_USE);
    expect(screen.queryByRole("group", CONFIRM_BOX)).toBeNull();
    expect(screen.queryByRole("button", CONFIRM)).toBeNull();
    expect(screen.getByRole("button", ROW_MENU)).toBeTruthy();
  });

  it("for lack of access closes the confirmation with today's sentence", async () => {
    const user = userEvent.setup();
    remove.mockRejectedValue(refuse("FORBIDDEN"));
    renderPage();
    await confirmDelete(user);

    await noticeHasFocus(
      "Sua conta não tem acesso a esta loja ou a esta ação."
    );
    expect(screen.queryByRole("button", CONFIRM)).toBeNull();
  });

  it.each([
    ["deleted elsewhere", refuse("CONFLICT", "category_deleted")],
    ["gone", refuse("NOT_FOUND")],
  ])(
    "of a category %s does not ask again when the list comes back",
    async (_name, refusal) => {
      const user = userEvent.setup();
      list
        .mockResolvedValueOnce({ categories: [category("Camisetas")] })
        .mockRejectedValueOnce(refuse("FORBIDDEN"));
      remove.mockRejectedValue(refusal);
      renderPage();
      await confirmDelete(user);
      await user.click(
        await screen.findByRole("button", { name: "Tentar novamente" })
      );

      expect(await screen.findByRole("button", ROW_MENU)).toBeTruthy();
      expect(screen.queryByRole("button", CONFIRM)).toBeNull();
    }
  );

  it("leaves open the confirmation the person opened on another row while it waited", async () => {
    const user = userEvent.setup();
    list.mockResolvedValue({
      categories: [category("Camisetas"), category("Bonés", "42")],
    });
    let answer: (cause: unknown) => void = () => undefined;
    remove.mockReturnValue(
      new Promise((_resolve, reject) => {
        answer = reject;
      })
    );
    renderPage();
    await confirmDelete(user);
    await askToDelete(user, "Bonés");

    answer(refuse("CONFLICT", "category_in_use"));

    await noticeHasFocus(IN_USE);
    expect(
      screen.getByRole("group", { name: "Confirmar exclusão de Bonés" })
    ).toBeTruthy();
    expect(screen.queryByRole("group", CONFIRM_BOX)).toBeNull();
  });
});

const IN_DOUBT =
  "A alteração não foi confirmada. Pode ter sido salva: confira antes de repetir.";
const NOT_DONE = "Não foi possível concluir a alteração. Tente novamente.";

describe("a removal with no final answer", () => {
  it.each([
    ["no answer", new NoWorkerAnswerError("unproven"), IN_DOUBT],
    ["a 503", refuse("SERVICE_UNAVAILABLE"), IN_DOUBT],
    ["a 500", refuse("INTERNAL_SERVER_ERROR"), IN_DOUBT],
    ["too many requests", refuse("TOO_MANY_REQUESTS"), NOT_DONE],
  ])(
    "after %s keeps the confirmation open and sends again",
    async (_name, failure, sentence) => {
      const user = userEvent.setup();
      remove.mockRejectedValue(failure);
      renderPage();
      await confirmDelete(user);

      expect(await screen.findByText(sentence)).toBeTruthy();
      const again = screen.getByRole("button", CONFIRM);
      await waitFor(() =>
        expect((again as HTMLButtonElement).disabled).toBe(false)
      );
      await user.click(again);

      await waitFor(() => expect(remove).toHaveBeenCalledTimes(2));
      expect(screen.getByRole("group", CONFIRM_BOX)).toBeTruthy();
    }
  );
});

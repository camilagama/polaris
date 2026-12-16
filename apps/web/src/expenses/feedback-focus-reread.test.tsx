// @vitest-environment happy-dom
import type { ExpenseCategoryReadModel } from "@polaris/contracts";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { browserConnection } from "../lib/browser-connection";
import { focusLater } from "../lib/focus";

const renameCategory = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    expense: { renameCategory: (i: unknown) => renameCategory(i) },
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

import { ExpenseCategoriesPanel } from "./expense-categories-panel";

const category = {
  archivedAt: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  groupKey: "operational",
  id: "f0000000-0000-4000-8000-000000000001",
  name: "Frete",
  organizationId: "org_1",
  status: "active",
  systemKey: null,
  updatedAt: "2026-01-01T00:00:00.000Z",
  version: 1,
} as ExpenseCategoryReadModel;

const noop = () => undefined;
const ALREADY_USED = /Já existe uma categoria com esse nome/;
const WHOLE_SENTENCE = /A lista foi atualizada\./;

function deferredRead() {
  let finish: (read: boolean) => void = noop;
  const promise = new Promise<boolean>((done) => {
    finish = done;
  });
  return { finish: () => finish(true), wait: () => promise };
}

/** The browser drops the focus of a control that turns `disabled`; happy-dom keeps it, so the test lets it go while the command runs. */
function releaseFocus() {
  if (document.activeElement instanceof HTMLElement) {
    document.activeElement.blur();
  }
}

function conflict() {
  return Object.assign(new Error("version_conflict"), {
    code: "CONFLICT",
    data: { reason: "version_conflict" },
    status: 409,
  });
}

const theAlert = () =>
  screen.getByRole("alert").closest<HTMLElement>("[tabindex]");

const focusIsOnTheAlert = () =>
  waitFor(() => {
    const alert = theAlert();
    expect(alert).not.toBeNull();
    expect(document.activeElement).toBe(alert);
  });

async function focusHadItsTurn() {
  await new Promise<void>((done) => setImmediate(done));
  await new Promise<void>((done) => focusLater(done));
}

async function openRename(
  user: ReturnType<typeof userEvent.setup>,
  onReload: () => Promise<boolean>
) {
  render(
    <ExpenseCategoriesPanel
      onReload={onReload}
      onUpsert={noop}
      organizationId="org_1"
      state={{ categories: [category], error: null, isLoading: false }}
    />
  );
  await user.click(
    screen.getByRole("button", { name: "Mais ações para Frete" })
  );
  await user.click(
    await screen.findByRole("menuitem", { name: "Renomear categoria Frete" })
  );
  const name = await screen.findByLabelText("Nome da categoria");
  await user.clear(name);
  await user.type(name, "Transporte");
  return name;
}

async function submitRename(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "Salvar alterações" }));
  await screen.findByText(ALREADY_USED);
}

beforeEach(() => {
  vi.spyOn(browserConnection, "isOnline").mockReturnValue(true);
  renameCategory.mockImplementation(() => {
    releaseFocus();
    return Promise.reject(conflict());
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  renameCategory.mockReset();
});

describe("A releitura que completa a frase de uma recusa", () => {
  it("não tira o foco nem o texto de quem voltou ao campo Nome", async () => {
    const reread = deferredRead();
    const user = userEvent.setup();
    const name = await openRename(user, reread.wait);
    await submitRename(user);
    await focusIsOnTheAlert();

    await user.click(name);
    await user.type(name, "s");
    const typed = (name as HTMLInputElement).value;
    reread.finish();
    await screen.findByText(WHOLE_SENTENCE);
    await focusHadItsTurn();

    expect(document.activeElement).toBe(name);
    expect((name as HTMLInputElement).value).toBe(typed);
  });

  it("deixa o foco no aviso quando a pessoa não saiu dele", async () => {
    const reread = deferredRead();
    const user = userEvent.setup();
    await openRename(user, reread.wait);
    await submitRename(user);
    await focusIsOnTheAlert();

    reread.finish();
    await screen.findByText(WHOLE_SENTENCE);
    await focusHadItsTurn();

    expect(document.activeElement).toBe(theAlert());
  });

  it("leva o foco ao aviso se ele estava na página", async () => {
    const reread = deferredRead();
    const user = userEvent.setup();
    await openRename(user, reread.wait);
    await submitRename(user);
    await focusHadItsTurn();
    releaseFocus();

    reread.finish();
    await screen.findByText(WHOLE_SENTENCE);

    await focusIsOnTheAlert();
  });
});

describe("Duas recusas seguidas com a mesma frase", () => {
  it("levam o foco ao aviso nas duas vezes", async () => {
    const reread = deferredRead();
    const user = userEvent.setup();
    const name = await openRename(user, reread.wait);
    await submitRename(user);
    await focusIsOnTheAlert();
    reread.finish();
    await screen.findByText(WHOLE_SENTENCE);
    await user.click(name);
    expect(document.activeElement).toBe(name);

    await user.click(screen.getByRole("button", { name: "Salvar alterações" }));
    await screen.findByText(ALREADY_USED);

    await focusIsOnTheAlert();
  });
});

// @vitest-environment happy-dom
import type { CategoryReadModel } from "@polaris/contracts";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { browserConnection } from "../lib/browser-connection";

const server = vi.hoisted(() => ({ create: vi.fn(), list: vi.fn() }));

vi.mock("../lib/current-organization", () => ({
  useCurrentOrganization: () => ({
    organization: { role: "owner", timezone: "America/Sao_Paulo" },
    organizationId: "org-a",
  }),
}));
vi.mock("../lib/orpc", () => ({
  orpcClient: { category: { create: server.create, list: server.list } },
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: () => Promise<unknown>) => read(),
}));
vi.mock("../lib/motion-level", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/motion-level")>()),
  useMotionLevel: () => "none" as const,
}));

const { ConnectionRequiredSlot } = await import(
  "../app-shell/connection-required-notice"
);
const { CategoriesPage } = await import("./categories-page");

const SHIRTS: CategoryReadModel = {
  archivedAt: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  deletedAt: null,
  id: "0199c2d0-0000-7000-8000-000000000041",
  name: "Camisetas",
  organizationId: "org-a",
  status: "active",
  updatedAt: "2026-10-14T12:00:00.000Z",
};

const LOAD_ERROR = "Tentar novamente";
const TYPED_STAYS =
  "Esta tela precisa de conexão. O que você digitou fica aqui enquanto esta página estiver aberta.";
const LOADS_BY_ITSELF =
  "Esta tela precisa de conexão. Ela carrega sozinha quando a conexão voltar.";

const serverError = { code: "INTERNAL_SERVER_ERROR" };
const noAnswer = () => new TypeError("Failed to fetch");

/** The connection of the tab: the screen's own hook sees it drop and come back. */
let up = true;
const listeners = new Set<() => void>();

function connection(online: boolean) {
  return act(async () => {
    up = online;
    for (const listener of listeners) {
      listener();
    }
    await Promise.resolve();
  });
}

async function dropAndReturn() {
  await connection(false);
  await connection(true);
}

/** The screen under the strip of the shell, as the route draws it. */
function screenUnderStrip() {
  return (
    <>
      <ConnectionRequiredSlot form />
      <CategoriesPage />
    </>
  );
}

async function openPage() {
  let view: ReturnType<typeof render> | undefined;
  await act(async () => {
    view = await Promise.resolve(render(screenUnderStrip()));
  });
  return view as ReturnType<typeof render>;
}

function holdNextRead() {
  let answer: (result: { categories: CategoryReadModel[] }) => void = () =>
    undefined;
  server.list.mockReturnValueOnce(
    new Promise((resolve) => {
      answer = resolve;
    })
  );
  return () =>
    act(async () => {
      await Promise.resolve(answer({ categories: [SHIRTS] }));
    });
}

const retry = () => screen.queryByRole("button", { name: LOAD_ERROR });
const skeleton = () => document.querySelector('[data-state="loading"]');
const nameField = () =>
  screen.getByLabelText("Nome da categoria") as HTMLInputElement;

/** The sentence of the strip of the shell; an open form dialog says its own copy of it. */
const stripText = () =>
  document.getElementById("connection-required-text")?.textContent;

describe("Categorias, o que a volta da conexão lê", () => {
  beforeEach(() => {
    server.create.mockReset();
    server.list.mockReset();
    server.list.mockResolvedValue({ categories: [SHIRTS] });
    up = true;
    listeners.clear();
    vi.spyOn(browserConnection, "isOnline").mockImplementation(() => up);
    vi.spyOn(browserConnection, "subscribe").mockImplementation((listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    });
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("aberta sem conexão, a volta lê uma vez, com o esqueleto, e mostra a lista", async () => {
    up = false;
    server.list.mockRejectedValueOnce(noAnswer());
    await openPage();
    expect(retry()).not.toBeNull();
    const answer = holdNextRead();

    await connection(true);

    expect(server.list).toHaveBeenCalledTimes(2);
    expect(skeleton()).not.toBeNull();
    expect(retry()).toBeNull();
    await answer();
    expect(screen.getByText("Camisetas")).toBeTruthy();
  });

  it("com o erro do servidor, a queda e volta lê uma vez e mostra a lista", async () => {
    server.list.mockRejectedValueOnce(serverError);
    await openPage();
    expect(retry()).not.toBeNull();

    await dropAndReturn();

    expect(server.list).toHaveBeenCalledTimes(2);
    expect(screen.getByText("Camisetas")).toBeTruthy();
    expect(retry()).toBeNull();
  });

  it("com o erro do servidor e sem queda, não lê sozinha", async () => {
    server.list.mockRejectedValue(serverError);
    const view = await openPage();

    await act(async () => {
      view.rerender(screenUnderStrip());
      await new Promise<void>((done) => setImmediate(done));
    });

    expect(server.list).toHaveBeenCalledTimes(1);
    expect(retry()).not.toBeNull();
  });

  it("com a lista já lida, a queda e volta não lê de novo", async () => {
    await openPage();

    await dropAndReturn();

    expect(server.list).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Camisetas")).toBeTruthy();
  });

  it("sem conexão, a faixa diz que a tela carrega sozinha com nada lido, e que o digitado fica com a lista lida", async () => {
    up = false;
    server.list.mockRejectedValueOnce(noAnswer());
    await openPage();
    expect(screen.getByText(LOADS_BY_ITSELF)).toBeTruthy();
    expect(screen.queryByText(TYPED_STAYS)).toBeNull();

    await connection(true);
    await connection(false);

    expect(screen.getByText(TYPED_STAYS)).toBeTruthy();
    expect(screen.queryByText(LOADS_BY_ITSELF)).toBeNull();
  });

  it("com um rascunho guardado e nada lido, a faixa diz que o digitado fica e a volta não o apaga", async () => {
    const user = userEvent.setup();
    up = false;
    server.list.mockRejectedValueOnce(noAnswer());
    await openPage();
    await user.click(screen.getByRole("button", { name: "Nova categoria" }));
    await user.type(nameField(), "Bonés");
    await user.keyboard("{Escape}");

    expect(screen.getByText(TYPED_STAYS)).toBeTruthy();
    await connection(true);

    expect(screen.getByText("Camisetas")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Nova categoria" }));
    expect(nameField().value).toBe("Bonés");
  });

  it("a volta relê sem fechar o formulário aberto", async () => {
    const user = userEvent.setup();
    up = false;
    server.list.mockRejectedValueOnce(noAnswer());
    await openPage();
    await user.click(screen.getByRole("button", { name: "Nova categoria" }));
    await user.type(nameField(), "Bonés");
    expect(stripText()).toBe(TYPED_STAYS);

    await connection(true);

    expect(server.list).toHaveBeenCalledTimes(2);
    expect(nameField().value).toBe("Bonés");
  });

  it("a releitura não apaga o aviso do resultado do que foi salvo", async () => {
    const user = userEvent.setup();
    server.list.mockRejectedValue(serverError);
    server.create.mockResolvedValue({ ...SHIRTS, name: "Bonés" });
    await openPage();
    await user.click(screen.getByRole("button", { name: "Nova categoria" }));
    await user.type(nameField(), "Bonés");
    await user.click(
      screen.getByRole("button", { name: "Adicionar categoria" })
    );
    expect(screen.getByText("Categoria “Bonés” adicionada.")).toBeTruthy();
    expect(retry()).not.toBeNull();
    server.list.mockResolvedValue({ categories: [SHIRTS] });

    await dropAndReturn();

    expect(screen.getByText("Camisetas")).toBeTruthy();
    expect(screen.getByText("Categoria “Bonés” adicionada.")).toBeTruthy();
  });
});

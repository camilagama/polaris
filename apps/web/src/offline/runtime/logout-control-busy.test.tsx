// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { settleLateRead } from "../../lib/late-read-test-support";
import type { BlockedWorkspace } from "../logout-guard";

const mocks = vi.hoisted(() => ({
  discardAndLeave: vi.fn(),
  logoutDependencies: vi.fn(),
  startLogout: vi.fn(),
}));

vi.mock("../../lib/orpc", () => ({ orpcClient: {} }));
vi.mock("./runtime-context", () => ({
  useOfflineRuntime: () => ({}),
}));
vi.mock("./logout-dependencies", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./logout-dependencies")>()),
  logoutDependencies: mocks.logoutDependencies,
}));
vi.mock("./logout-flow", () => ({
  discardAndLeave: mocks.discardAndLeave,
  startLogout: mocks.startLogout,
}));

const { LogoutControl } = await import("./logout-control");

const workspace: BlockedWorkspace = {
  attention: { items: [{}] as never, waitingBehind: 0 },
  label: "Loja Centro",
  pending: 0,
  reason: "refused",
  sending: 0,
  total: 1,
};
const UNREADABLE =
  "Não foi possível verificar o trabalho guardado neste aparelho agora. Tente novamente com conexão, depois que o app terminar de abrir.";
const PANEL_BUTTONS = [
  "Tentar enviar novamente",
  "Ver Pendências",
  "Ficar conectado",
  "Descartar e sair…",
];

const button = (name: string) =>
  screen.getByRole<HTMLButtonElement>("button", { name });
const press = (name: string) => settleLateRead(() => button(name).click());

async function openPanel() {
  mocks.startLogout.mockResolvedValueOnce({
    blocked: [workspace],
    status: "blocked",
  });
  render(<LogoutControl />);
  await press("Sair");
}

/** The device's queue still opening: it answers only when the test says so. */
function holdOpening() {
  let resolve: (deps: object | null) => void = () => undefined;
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise<object | null>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  mocks.logoutDependencies.mockReturnValueOnce(promise);
  return { reject, resolve };
}

async function confirmDiscard() {
  await press("Descartar e sair…");
  await press("Descartar e sair");
}

beforeEach(() => {
  mocks.discardAndLeave.mockReset().mockResolvedValue({ status: "signed_out" });
  mocks.startLogout.mockReset().mockResolvedValue({ status: "signed_out" });
  mocks.logoutDependencies.mockReset().mockResolvedValue({});
});

afterEach(cleanup);

describe("com a fila do aparelho ainda abrindo", () => {
  it("depois de Descartar e sair, Ficar conectado está desligado e o painel não fecha", async () => {
    await openPanel();
    const opening = holdOpening();

    await confirmDiscard();

    expect(button("Ficar conectado").disabled).toBe(true);
    act(() => button("Ficar conectado").click());
    expect(screen.getByRole("alertdialog")).toBeTruthy();

    await settleLateRead(() => opening.resolve({}));

    expect(mocks.discardAndLeave).toHaveBeenCalledTimes(1);
  });

  it("depois de Descartar e sair, todos os botões do painel ficam desligados", async () => {
    await openPanel();
    holdOpening();

    await confirmDiscard();

    for (const name of PANEL_BUTTONS) {
      expect(button(name).disabled, name).toBe(true);
    }
    expect(screen.getByRole("status").textContent).toBe("Saindo…");
  });

  it("um segundo toque em Sair não começa outra saída", async () => {
    const opening = holdOpening();
    render(<LogoutControl />);

    await press("Sair");
    expect(button("Sair").disabled).toBe(true);
    await press("Sair");
    await settleLateRead(() => opening.resolve({}));

    expect(mocks.logoutDependencies).toHaveBeenCalledTimes(1);
    expect(mocks.startLogout).toHaveBeenCalledTimes(1);
  });

  it("um segundo toque em Tentar enviar novamente não começa outra saída", async () => {
    await openPanel();
    mocks.logoutDependencies.mockClear();
    mocks.startLogout.mockClear();
    const opening = holdOpening();

    await press("Tentar enviar novamente");
    expect(button("Tentar enviar novamente").disabled).toBe(true);
    await press("Tentar enviar novamente");
    await settleLateRead(() => opening.resolve({}));

    expect(mocks.logoutDependencies).toHaveBeenCalledTimes(1);
    expect(mocks.startLogout).toHaveBeenCalledTimes(1);
  });
});

describe.each([
  ["não pode ser lida", (opening: Opening) => opening.resolve(null)],
  ["dá erro", (opening: Opening) => opening.reject(new Error("indexeddb"))],
])("a fila que %s depois de Descartar e sair", (_how, fail) => {
  it("religa os botões, diz o que houve e não descarta nada", async () => {
    await openPanel();
    const opening = holdOpening();
    await confirmDiscard();
    for (const name of PANEL_BUTTONS) {
      expect(button(name).disabled, name).toBe(true);
    }

    await settleLateRead(() => fail(opening));

    for (const name of PANEL_BUTTONS) {
      expect(button(name).disabled, name).toBe(false);
    }
    expect(screen.getByRole("alert").textContent).toContain(UNREADABLE);
    expect(screen.queryByRole("status")).toBeNull();
    expect(mocks.discardAndLeave).not.toHaveBeenCalled();
  });
});

describe("Ficar conectado sem ação em andamento", () => {
  it("fecha o painel e devolve o foco a Sair", async () => {
    await openPanel();

    await press("Ficar conectado");

    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(document.activeElement).toBe(button("Sair"));
  });
});

type Opening = ReturnType<typeof holdOpening>;

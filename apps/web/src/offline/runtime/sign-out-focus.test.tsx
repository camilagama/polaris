// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BlockedWorkspace } from "../logout-guard";
import type { LogoutFlowResult } from "./logout-flow";

const flow = vi.hoisted(() => ({
  discardAndLeave: vi.fn(),
  startLogout: vi.fn(),
}));

vi.mock("../../lib/orpc", () => ({ orpcClient: {} }));
vi.mock("../../app-shell/signed-in-email", () => ({
  useSignedInEmail: () => "ana@exemplo.com",
}));
vi.mock("./runtime-context", () => ({
  useOfflineRuntime: () => ({}),
}));
vi.mock("./logout-dependencies", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./logout-dependencies")>()),
  logoutDependencies: () => Promise.resolve({}),
}));
vi.mock("./logout-flow", () => flow);

const { LogoutControl, SignedInAs } = await import("./logout-control");

const workspace: BlockedWorkspace = {
  attention: { items: [], waitingBehind: 0 },
  label: "Loja Centro",
  pending: 2,
  reason: "offline",
  sending: 0,
  total: 2,
};
const DISCARD_PHRASE = /Isto apaga 2 alterações/;
const BLOCKED: LogoutFlowResult = { blocked: [workspace], status: "blocked" };

async function settle() {
  await act(async () => {
    await Promise.resolve();
  });
}

async function click(target: HTMLElement) {
  act(() => {
    target.focus();
  });
  await act(async () => {
    target.click();
    await Promise.resolve();
  });
  await settle();
}

function deferred() {
  let resolve: (value: LogoutFlowResult) => void = () => undefined;
  const promise = new Promise<LogoutFlowResult>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

async function answer(
  pending: ReturnType<typeof deferred>,
  result: LogoutFlowResult
) {
  await act(async () => {
    pending.resolve(result);
    await Promise.resolve();
  });
  await settle();
}

async function openPanel(screenName: "control" | "signed-in-as") {
  flow.startLogout.mockResolvedValueOnce(BLOCKED);
  render(screenName === "control" ? <LogoutControl /> : <SignedInAs />);
  const leave = screen.getByRole("button", { name: "Sair" });
  await click(leave);
  return leave;
}

const panelBox = () => screen.getByRole("alertdialog").parentElement;
const button = (name: string) => screen.getByRole("button", { name });
const confirmBox = () => screen.getByRole("group", { name: DISCARD_PHRASE });

beforeEach(() => {
  flow.discardAndLeave.mockReset();
  flow.startLogout.mockReset();
});

afterEach(() => {
  cleanup();
});

describe("Sair: o foco acompanha o painel do trabalho não enviado", () => {
  it("o painel recebe o foco quando abre", async () => {
    await openPanel("control");
    expect(document.activeElement).toBe(panelBox());
  });

  it("Descartar e sair… leva o foco ao bloco da confirmação, e Enter ali não descarta", async () => {
    await openPanel("control");
    await click(button("Descartar e sair…"));

    expect(document.activeElement).toBe(confirmBox());
    expect(document.activeElement?.tagName).not.toBe("BUTTON");
    fireEvent.keyDown(document.activeElement as Element, { key: "Enter" });
    fireEvent.keyUp(document.activeElement as Element, { key: "Enter" });
    expect(flow.discardAndLeave).not.toHaveBeenCalled();
  });

  it("Voltar devolve o foco a Descartar e sair…, sem descartar nada", async () => {
    await openPanel("control");
    await click(button("Descartar e sair…"));
    await click(button("Voltar"));

    expect(document.activeElement).toBe(button("Descartar e sair…"));
    expect(flow.discardAndLeave).not.toHaveBeenCalled();
  });

  it("Tentar enviar novamente com a saída em curso deixa o foco na caixa do painel", async () => {
    await openPanel("control");
    const retry = deferred();
    flow.startLogout.mockReturnValueOnce(retry.promise);
    await click(button("Tentar enviar novamente"));

    expect(document.activeElement).toBe(panelBox());

    await answer(retry, BLOCKED);
    expect(screen.getByRole("alertdialog")).toBeTruthy();
    expect(document.activeElement).toBe(panelBox());
  });

  it("Descartar e sair com a saída em curso deixa o foco na caixa do painel", async () => {
    await openPanel("control");
    await click(button("Descartar e sair…"));
    const discarding = deferred();
    flow.discardAndLeave.mockReturnValueOnce(discarding.promise);
    await click(button("Descartar e sair"));

    expect(flow.discardAndLeave).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(panelBox());

    await answer(discarding, { status: "sign_out_failed" });
    expect(document.activeElement).toBe(screen.getByRole("alert"));
  });

  it("falha ao sair leva o foco à mensagem, como antes", async () => {
    await openPanel("control");
    flow.startLogout.mockResolvedValueOnce({ status: "sign_out_failed" });
    await click(button("Tentar enviar novamente"));

    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("alert"));
  });

  it("Ficar conectado devolve o foco ao Sair do controle", async () => {
    const leave = await openPanel("control");
    await click(button("Ficar conectado"));

    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(document.activeElement).toBe(leave);
  });

  it("Ficar conectado devolve o foco ao Sair da linha Entrou como…", async () => {
    const leave = await openPanel("signed-in-as");
    await click(button("Ficar conectado"));

    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(document.activeElement).toBe(leave);
  });
});

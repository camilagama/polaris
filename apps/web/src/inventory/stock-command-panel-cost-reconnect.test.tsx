// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { LocalWorkspace } from "../offline/runtime/use-local-workspace";
import { StockCommandPanel } from "./stock-command-panel";
import type { StockTarget } from "./stock-target";

const connection = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  const state = { online: true };
  return {
    listeners,
    set(online: boolean) {
      state.online = online;
      for (const listener of listeners) {
        listener();
      }
    },
    state,
  };
});
const device = vi.hoisted(() => ({ queue: vi.fn() }));
const rpc = vi.hoisted(() => ({
  getBalance: vi.fn(),
  inventoryCount: vi.fn(),
  receiveStock: vi.fn(),
  writeOffStock: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({ orpcClient: { inventory: rpc } }));
vi.mock("./queue-offline-stock", () => ({ queueOfflineStock: device.queue }));
vi.mock("../lib/browser-connection", () => ({
  browserConnection: {
    isOnline: () => connection.state.online,
    mayRetryRead: () => false,
    subscribe: (listener: () => void) => {
      connection.listeners.add(listener);
      return () => connection.listeners.delete(listener);
    },
  },
}));

afterEach(() => {
  cleanup();
  connection.state.online = true;
  connection.listeners.clear();
  vi.clearAllMocks();
});

const target: StockTarget = {
  archived: false,
  movingAverageCost: null,
  productName: "Camiseta Polaris",
  quantity: 26,
  variantId: "0199c2d0-0000-7000-8000-00000000b001",
  variantText: "Azul / M",
  version: 3,
};

const local = { runtime: {} } as unknown as LocalWorkspace;
const noop = () => undefined;
const CONFIRM = "Confirmar custo";
const NOTICE =
  "Sem conexão. O custo não foi gravado: confirme de novo quando a conexão voltar.";

const panel = (props: Partial<ComponentProps<typeof StockCommandPanel>>) => (
  <StockCommandPanel
    action="cost"
    onBalance={noop}
    onClose={noop}
    onReloadList={noop}
    organizationId="0199c2d0-0000-7000-8000-00000000a001"
    target={target}
    today="2026-11-03"
    {...props}
  />
);

const button = (name: string) => screen.getByRole("button", { name });
const costField = () =>
  screen.getByLabelText<HTMLInputElement>("Custo de cada unidade");
const goOffline = () => act(() => connection.set(false));
const goOnline = () => act(() => connection.set(true));
const settle = () =>
  act(
    () =>
      new Promise<void>((resolve) => {
        window.setTimeout(resolve, 0);
      })
  );
const sent = () =>
  rpc.receiveStock.mock.calls.length +
  rpc.inventoryCount.mock.calls.length +
  rpc.writeOffStock.mock.calls.length;

const summary = () => screen.getByRole("region", { name: "Resumo da revisão" });

/**
 * The page hands the panel the device's copy only while there is no connection: the cost is refused over it. A touch
 * that does not focus the button (Safari) leaves the focus on the summary, and the notice takes it.
 */
async function refuseCost(focused: "button" | "summary" = "summary") {
  const view = render(panel({}));
  fireEvent.change(costField(), { target: { value: "40" } });
  fireEvent.click(button("Revisar"));
  await goOffline();
  view.rerender(panel({ local }));
  (focused === "button" ? button(CONFIRM) : summary()).focus();
  fireEvent.click(button(CONFIRM));
  await settle();
  return view;
}

describe("o custo recusado com a cópia no aparelho, quando a conexão volta", () => {
  it("o aviso sai, o custo digitado fica e nenhum pedido é feito", async () => {
    const view = await refuseCost();
    expect(screen.getByRole("alert").textContent).toBe(NOTICE);

    await goOnline();
    view.rerender(panel({}));
    await settle();

    expect(screen.queryByRole("alert")).toBeNull();
    expect(costField().value).toBe("40");
    expect(sent()).toBe(0);
    expect(device.queue).not.toHaveBeenCalled();
  });

  it("o foco que estava no aviso vai para o botão de confirmar", async () => {
    await refuseCost();
    expect(document.activeElement).toBe(screen.getByRole("alert"));

    await goOnline();

    expect(document.activeElement).toBe(button(CONFIRM));
  });

  it("o foco que o toque deixou no botão fica nele", async () => {
    await refuseCost("button");

    await goOnline();

    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.activeElement).toBe(button(CONFIRM));
  });

  it("o foco em outro controle fica onde está", async () => {
    await refuseCost();
    button("Fechar").focus();

    await goOnline();

    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.activeElement).toBe(button("Fechar"));
  });

  it("o foco na página, fora de qualquer controle, não é puxado", async () => {
    await refuseCost();
    act(() => (document.activeElement as HTMLElement).blur());

    await goOnline();

    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.activeElement).toBe(document.body);
  });

  it("de volta aos campos, o foco do aviso vai para o botão que está no lugar do de confirmar", async () => {
    await refuseCost();
    fireEvent.click(button("Voltar"));
    act(() => screen.getByRole("alert").focus());

    await goOnline();

    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.activeElement).toBe(button("Revisar"));
  });

  it("confirmar depois disso envia uma vez só", async () => {
    rpc.inventoryCount.mockReturnValue(new Promise(() => undefined));
    const view = await refuseCost();
    await goOnline();
    view.rerender(panel({}));
    expect(screen.queryByRole("alert")).toBeNull();

    fireEvent.click(button(CONFIRM));
    fireEvent.click(screen.getByRole("button", { name: "Registrando…" }));
    await settle();

    expect(rpc.inventoryCount).toHaveBeenCalledTimes(1);
    expect(sent()).toBe(1);
    expect(device.queue).not.toHaveBeenCalled();
  });
});

describe("a recusa sem cópia no aparelho, quando a conexão volta", () => {
  it("o foco que estava no aviso vai para o botão de confirmar", async () => {
    render(panel({ action: "count" }));
    fireEvent.change(screen.getByLabelText("Quantidade contada"), {
      target: { value: "40" },
    });
    fireEvent.click(button("Revisar"));
    await goOffline();
    fireEvent.click(button("Confirmar contagem"));
    await settle();
    act(() => screen.getByRole("alert").focus());

    await goOnline();

    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.activeElement).toBe(button("Confirmar contagem"));
    expect(sent()).toBe(0);
  });
});

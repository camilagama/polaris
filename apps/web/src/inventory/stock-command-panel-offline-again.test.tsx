// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { LocalWorkspace } from "../offline/runtime/use-local-workspace";
import type { StockAction } from "./stock-command-model";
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
  movingAverageCost: "12.000000",
  productName: "Camiseta Polaris",
  quantity: 26,
  variantId: "0199c2d0-0000-7000-8000-00000000b001",
  variantText: "Azul / M",
  version: 3,
};

const noop = () => undefined;

const settle = () =>
  act(
    () =>
      new Promise<void>((resolve) => {
        window.setTimeout(resolve, 0);
      })
  );

const button = (name: string) => screen.getByRole("button", { name });
const goOffline = () => act(() => connection.set(false));
const goOnline = () => act(() => connection.set(true));
const sent = () =>
  rpc.receiveStock.mock.calls.length +
  rpc.inventoryCount.mock.calls.length +
  rpc.writeOffStock.mock.calls.length;

/** Opens the panel, fills it, reviews, drops the connection and touches confirm once. */
async function refuseOnce(
  action: StockAction,
  label: string,
  confirm: string,
  local?: LocalWorkspace
) {
  render(
    <StockCommandPanel
      action={action}
      local={local}
      onBalance={noop}
      onClose={noop}
      onReloadList={noop}
      organizationId="0199c2d0-0000-7000-8000-00000000a001"
      target={
        action === "cost" ? { ...target, movingAverageCost: null } : target
      }
      today="2026-11-03"
    />
  );
  fireEvent.change(screen.getByLabelText(label), { target: { value: "40" } });
  fireEvent.click(button("Revisar"));
  await goOffline();
  button(confirm).focus();
  fireEvent.click(button(confirm));
  await settle();
}

async function touchAgain(confirm: string) {
  const first = screen.getByRole("alert");
  fireEvent.click(button(confirm));
  await settle();
  return first;
}

const CASES = [
  ["receive", "Custo de cada unidade", "Confirmar recebimento"],
  ["count", "Quantidade contada", "Confirmar contagem"],
  ["cost", "Custo de cada unidade", "Confirmar custo"],
] as const;

describe.each(CASES)(
  "segundo toque em confirmar sem conexão: %s",
  (action, label, confirm) => {
    it("desenha um alerta novo, só um, com o mesmo texto, o foco no botão e nada enviado", async () => {
      await refuseOnce(action, label, confirm);
      const text = screen.getByRole("alert").textContent;

      const first = await touchAgain(confirm);

      const alerts = screen.getAllByRole("alert");
      expect(alerts).toHaveLength(1);
      expect(alerts[0]).not.toBe(first);
      expect(first.isConnected).toBe(false);
      expect(alerts[0]?.textContent).toBe(text);
      expect(document.activeElement).toBe(button(confirm));
      expect(sent()).toBe(0);
      expect(device.queue).not.toHaveBeenCalled();

      const second = await touchAgain(confirm);
      expect(screen.getByRole("alert")).not.toBe(second);
    });

    it("ao voltar a conexão o aviso do segundo toque sai", async () => {
      await refuseOnce(action, label, confirm);
      await touchAgain(confirm);

      await goOnline();

      expect(screen.queryByRole("alert")).toBeNull();
      expect(sent()).toBe(0);
    });
  }
);

describe("quando o foco estava no próprio aviso", () => {
  it("o toque que não tira o foco dele o leva ao aviso novo, não ao corpo da página", async () => {
    await refuseOnce("count", "Quantidade contada", "Confirmar contagem");
    const first = screen.getByRole("alert");
    act(() => first.focus());
    expect(document.activeElement).toBe(first);

    await touchAgain("Confirmar contagem");

    expect(document.activeElement).not.toBe(first);
    expect(document.activeElement).toBe(screen.getByRole("alert"));
  });
});

describe("o custo recusado com a cópia no aparelho", () => {
  const local = { runtime: {} } as unknown as LocalWorkspace;

  it("também é anunciado de novo no segundo toque, sem guardar nada", async () => {
    await refuseOnce("cost", "Custo de cada unidade", "Confirmar custo", local);

    const first = await touchAgain("Confirmar custo");

    const alerts = screen.getAllByRole("alert");
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).not.toBe(first);
    expect(document.activeElement).toBe(button("Confirmar custo"));
    expect(device.queue).not.toHaveBeenCalled();
    expect(sent()).toBe(0);
  });
});

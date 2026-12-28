// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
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
  device.queue.mockReset();
  rpc.getBalance.mockReset();
  rpc.inventoryCount.mockReset();
  rpc.receiveStock.mockReset();
  rpc.writeOffStock.mockReset();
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

type Props = Partial<ComponentProps<typeof StockCommandPanel>>;

function panel(action: StockAction, props: Props = {}) {
  return (
    <StockCommandPanel
      action={action}
      onBalance={noop}
      onClose={noop}
      onReloadList={noop}
      organizationId="0199c2d0-0000-7000-8000-00000000a001"
      target={
        action === "cost" ? { ...target, movingAverageCost: null } : target
      }
      today="2026-11-03"
      {...props}
    />
  );
}

const button = (name: string) => screen.getByRole("button", { name });
const press = (name: string) => fireEvent.click(button(name));
const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
const type = (label: string, value: string) =>
  fireEvent.change(field(label), { target: { value } });
const settle = () =>
  act(
    () =>
      new Promise<void>((resolve) => {
        window.setTimeout(resolve, 0);
      })
  );
const goOffline = () => act(() => connection.set(false));
const goOnline = () => act(() => connection.set(true));

interface Case {
  action: StockAction;
  confirm: string;
  fill: () => unknown;
  label: string;
  request: () => ReturnType<typeof vi.fn>;
  text: string;
  value: string;
}

const CASES: Case[] = [
  {
    action: "receive",
    confirm: "Confirmar recebimento",
    fill: () => type("Custo de cada unidade", "5"),
    label: "Custo de cada unidade",
    request: () => rpc.receiveStock,
    text: "Sem conexão. O recebimento não foi registrado: confirme de novo quando a conexão voltar.",
    value: "5",
  },
  {
    action: "count",
    confirm: "Confirmar contagem",
    fill: () => type("Quantidade contada", "40"),
    label: "Quantidade contada",
    request: () => rpc.inventoryCount,
    text: "Sem conexão. A contagem não foi registrada: confirme de novo quando a conexão voltar.",
    value: "40",
  },
  {
    action: "write_off",
    confirm: "Confirmar baixa",
    fill: async () => {
      type("Quantidade a baixar", "3");
      const user = userEvent.setup();
      await user.click(
        screen.getByRole("combobox", { name: "Motivo da baixa" })
      );
      await user.click(await screen.findByRole("option", { name: "Avariado" }));
    },
    label: "Quantidade a baixar",
    request: () => rpc.writeOffStock,
    text: "Sem conexão. A baixa não foi registrada: confirme de novo quando a conexão voltar.",
    value: "3",
  },
  {
    action: "cost",
    confirm: "Confirmar custo",
    fill: () => type("Custo de cada unidade", "5"),
    label: "Custo de cada unidade",
    request: () => rpc.inventoryCount,
    text: "Sem conexão. O custo não foi gravado: confirme de novo quando a conexão voltar.",
    value: "5",
  },
];

const RESULT = {
  balance: {
    movingAverageCost: "12.000000",
    quantity: 40,
    variantId: target.variantId,
    version: 4,
  },
  movement: { createdAt: "2026-11-03T12:00:00.000Z" },
  replayed: false,
};

async function review(found: Case, props: Props = {}) {
  render(panel(found.action, props));
  await found.fill();
  press("Revisar");
}

const sent = () =>
  rpc.receiveStock.mock.calls.length +
  rpc.inventoryCount.mock.calls.length +
  rpc.writeOffStock.mock.calls.length;

describe.each(CASES)("confirmar sem conexão e sem cópia: $action", (found) => {
  async function refuse() {
    await review(found);
    await goOffline();
    button(found.confirm).focus();
    press(found.confirm);
    await settle();
  }

  it("não envia nada, diz por quê e não trava a tentativa", async () => {
    await refuse();
    expect(sent()).toBe(0);
    expect(device.queue).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toBe(found.text);
    expect(screen.queryByText("Tentar novamente")).toBeNull();
    expect(button("Voltar")).toBeTruthy();
    expect(button("Fechar")).toBeTruthy();
    expect(document.activeElement).toBe(button(found.confirm));
  });

  it("o que foi digitado fica, e Voltar o deixa editável", async () => {
    await refuse();
    press("Voltar");
    expect(field(found.label).value).toBe(found.value);
    expect(field(found.label).matches(":disabled")).toBe(false);
  });

  it("com a conexão de volta o texto sai, nada vai sozinho e o mesmo botão envia uma vez", async () => {
    found.request().mockResolvedValue(RESULT);
    await refuse();
    await goOnline();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(sent()).toBe(0);
    expect(document.activeElement).toBe(button(found.confirm));
    press(found.confirm);
    await settle();
    expect(found.request()).toHaveBeenCalledTimes(1);
    expect(sent()).toBe(1);
  });
});

const COUNT = CASES[1] as Case;

describe("a falta de conexão que o app não sabia ou já travou", () => {
  it("o pedido que saiu e ficou sem resposta continua travando", async () => {
    rpc.inventoryCount.mockRejectedValue(new TypeError("Failed to fetch"));
    await review(COUNT);
    press(COUNT.confirm);
    await settle();
    expect(rpc.inventoryCount).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("alert").textContent).toContain(
      "A tentativa ficou bloqueada para edição"
    );
    expect(button("Tentar novamente")).toBeTruthy();
  });

  it("a tentativa travada é reenviada como era, mesmo que o app já saiba que está sem conexão", async () => {
    rpc.inventoryCount.mockRejectedValue(new TypeError("Failed to fetch"));
    await review(COUNT);
    press(COUNT.confirm);
    await settle();
    await goOffline();
    press("Tentar novamente");
    await settle();
    expect(rpc.inventoryCount).toHaveBeenCalledTimes(2);
    expect(rpc.inventoryCount.mock.calls[1]).toEqual(
      rpc.inventoryCount.mock.calls[0]
    );
    expect(screen.getByRole("alert").textContent).toContain(
      "A tentativa ficou bloqueada para edição"
    );
  });
});

describe("com o uso sem conexão ligado", () => {
  const local = {
    runtime: {
      context: () => ({}),
      localDataChanged: noop,
      refreshCounts: () => Promise.resolve(),
      syncNow: () => Promise.resolve(),
    },
  } as unknown as LocalWorkspace;

  it("o movimento continua guardado no aparelho", async () => {
    device.queue.mockResolvedValue(RESULT);
    await review(COUNT, { local });
    await goOffline();
    press(COUNT.confirm);
    await settle();
    expect(device.queue).toHaveBeenCalledTimes(1);
    expect(sent()).toBe(0);
  });

  it("a recusa do custo segue a mesma regra: o aviso sai quando a conexão volta", async () => {
    const cost = CASES[3] as Case;
    await review(cost, { local });
    await goOffline();
    press(cost.confirm);
    await settle();
    expect(screen.getByRole("alert").textContent).toBe(cost.text);
    await goOnline();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(device.queue).not.toHaveBeenCalled();
    expect(sent()).toBe(0);
  });
});

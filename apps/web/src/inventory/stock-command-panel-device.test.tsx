// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import {
  type ComponentProps,
  useCallback,
  useState,
  useSyncExternalStore,
} from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { browserConnection } from "../lib/browser-connection";
import type { LocalWorkspace } from "../offline/runtime/use-local-workspace";
import { StockCommandPanel } from "./stock-command-panel";
import type { StockTarget } from "./stock-target";

const device = vi.hoisted(() => ({ queue: vi.fn() }));
const rpc = vi.hoisted(() => ({
  inventoryCount: vi.fn(),
  receiveStock: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({ orpcClient: { inventory: rpc } }));
vi.mock("./queue-offline-stock", () => ({ queueOfflineStock: device.queue }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  device.queue.mockReset();
  rpc.inventoryCount.mockReset();
  rpc.receiveStock.mockReset();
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
const KEPT = /contagem guardada neste aparelho/i;
const SERVER_BALANCE_LINE = /Saldo: 40 unidades · custo médio/;
const NOT_KEPT = /Não foi possível guardar neste aparelho/;

/** The device as the screen sees it: what waits to be sent is drawn from what the runtime was told. */
function fakeDevice() {
  const told = new Set<string>();
  const listeners = new Set<() => void>();
  const tell = (what: string) => {
    told.add(what);
    for (const listener of listeners) {
      listener();
    }
  };
  const local = {
    runtime: {
      context: () => ({}),
      localDataChanged: () => tell("lista do aparelho relida"),
      refreshCounts: () => Promise.resolve(),
      syncNow: () => {
        tell("envio pedido");
        return Promise.resolve();
      },
    },
  } as unknown as LocalWorkspace;
  function Told() {
    const said = useSyncExternalStore(
      (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      () => [...told].join(", ")
    );
    return <output>{said}</output>;
  }
  return { local, Told };
}

type Props = Partial<ComponentProps<typeof StockCommandPanel>>;

function panel(props: Props) {
  return (
    <StockCommandPanel
      action="count"
      onBalance={noop}
      onClose={noop}
      onReloadList={noop}
      organizationId="0199c2d0-0000-7000-8000-00000000a001"
      target={target}
      today="2026-11-03"
      {...props}
    />
  );
}

const press = (name: string) =>
  fireEvent.click(screen.getByRole("button", { name }));
const settle = () =>
  act(
    () =>
      new Promise<void>((resolve) => {
        window.setTimeout(resolve, 0);
      })
  );

function reviewCount() {
  fireEvent.change(screen.getByLabelText("Quantidade contada"), {
    target: { value: "40" },
  });
  press("Revisar");
}

const queuedResult = {
  balance: {
    movingAverageCost: null,
    quantity: 40,
    variantId: target.variantId,
    version: 3,
  },
  movement: { createdAt: "2026-11-03T12:00:00.000Z" },
  replayed: false,
};

describe("o movimento confirmado sem conexão", () => {
  async function confirmOnDevice() {
    device.queue.mockResolvedValue(queuedResult);
    const { local, Told } = fakeDevice();
    render(
      <>
        <Told />
        {panel({ local })}
      </>
    );
    reviewCount();
    press("Confirmar contagem");
    await settle();
  }

  it("fica no aparelho e não vai direto ao servidor", async () => {
    await confirmOnDevice();
    expect(screen.getByText(KEPT)).toBeTruthy();
    expect(device.queue).toHaveBeenCalledTimes(1);
    expect(rpc.inventoryCount).not.toHaveBeenCalled();
  });

  it("o aparelho relê a lista e pede o envio, caso a conexão já tenha voltado", async () => {
    await confirmOnDevice();
    expect(
      screen.getByText("lista do aparelho relida, envio pedido")
    ).toBeTruthy();
  });

  it("o aviso de guardado não traz a linha de saldo e custo, que o aparelho não sabe", async () => {
    await confirmOnDevice();
    expect(screen.getByText(KEPT)).toBeTruthy();
    expect(screen.queryByText(SERVER_BALANCE_LINE)).toBeNull();
  });

  it("se não der para guardar, o foco vai ao aviso", async () => {
    device.queue.mockRejectedValue(new Error("sem espaço"));
    render(panel({ local: fakeDevice().local }));
    reviewCount();
    screen.getByRole("region", { name: "Resumo da revisão" }).focus();
    press("Confirmar contagem");
    await settle();
    const notice = screen.getByRole("alert");
    expect(notice.textContent).toMatch(NOT_KEPT);
    expect(document.activeElement).toBe(notice);
  });
});

describe("a conexão que cai com o painel aberto", () => {
  const withoutCost: StockTarget = { ...target, movingAverageCost: null };

  function Dropping(props: Props) {
    const [local, setLocal] = useState<LocalWorkspace>();
    const drop = useCallback(() => setLocal(fakeDevice().local), []);
    return (
      <>
        <button onClick={drop} type="button">
          Derrubar a conexão
        </button>
        {panel({ ...props, local })}
      </>
    );
  }

  it("o custo não é enviado nem guardado, e o foco vai ao aviso que diz isso", async () => {
    render(<Dropping action="cost" target={withoutCost} />);
    fireEvent.change(screen.getByLabelText("Custo de cada unidade"), {
      target: { value: "5" },
    });
    press("Revisar");
    press("Derrubar a conexão");
    screen.getByRole("region", { name: "Resumo da revisão" }).focus();
    // the page hands the device's copy over only while the connection says it is down
    vi.spyOn(browserConnection, "isOnline").mockReturnValue(false);
    press("Confirmar custo");
    await settle();
    const notice = screen.getByRole("alert");
    expect(notice.textContent).toContain(
      "Sem conexão. O custo não foi gravado"
    );
    expect(document.activeElement).toBe(notice);
    expect(rpc.inventoryCount).not.toHaveBeenCalled();
    expect(device.queue).not.toHaveBeenCalled();
  });

  it("o aviso de receber deixa de oferecer Informar custo, que precisa de conexão", () => {
    render(
      <Dropping action="receive" onInformCost={noop} target={withoutCost} />
    );
    const offer = "Informar custo de Camiseta Polaris, Azul / M";
    expect(screen.getByRole("button", { name: offer })).toBeTruthy();
    press("Derrubar a conexão");
    expect(screen.queryByRole("button", { name: offer })).toBeNull();
  });
});

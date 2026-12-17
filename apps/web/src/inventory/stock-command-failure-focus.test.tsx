// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StockCommandPanel } from "./stock-command-panel";
import type { StockTarget } from "./stock-target";

const rpc = vi.hoisted(() => ({
  getBalance: vi.fn(),
  inventoryCount: vi.fn(),
  writeOffStock: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({ orpcClient: { inventory: rpc } }));
vi.mock("../lib/browser-connection", () => ({
  browserConnection: { isOnline: () => true, mayRetryRead: () => true },
}));

const target: StockTarget = {
  archived: false,
  movingAverageCost: null,
  productName: "Camiseta Polaris",
  quantity: 26,
  variantId: "0199c2d0-0000-7000-8000-00000000b001",
  variantText: "Azul / M",
  version: 3,
};

const REFUSAL = "Esta variante não existe mais nesta loja.";
const noop = () => undefined;
const VARIANT_GONE = {
  code: "CONFLICT",
  data: { reason: "inventory_variant_not_found" },
};
const NO_ANSWER = new Error("sem resposta");
const BALANCE_MOVED = /o saldo mudou/;
const NOTHING_TO_WRITE_OFF = /Não há saldo para baixar/;

interface Call {
  fail: (error: unknown) => Promise<void>;
}

/**
 * The browser drops the focus of a button that turns `disabled`; happy-dom keeps it there. The request starts before
 * React commits the `disabled`, so letting go of the focus here is what the browser does a moment later.
 * `elsewhere` is where a person who moved on during the send has the focus.
 */
function sending(elsewhere?: () => HTMLElement): Call {
  const pending: Array<(error: unknown) => void> = [];
  rpc.inventoryCount.mockImplementation(() => {
    if (elsewhere) {
      elsewhere().focus();
    } else if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    return new Promise((_resolve, reject) => {
      pending.push(reject);
    });
  });
  return {
    fail: (error) =>
      act(async () => {
        pending.shift()?.(error);
        await Promise.resolve();
      }),
  };
}

const afterFocusTimers = () =>
  act(
    () =>
      new Promise<void>((resolve) => {
        window.setTimeout(resolve, 0);
      })
  );

function press(name: string) {
  const button = screen.getByRole("button", { name });
  button.focus();
  fireEvent.click(button);
  return button;
}

function open(
  onReloadList: () => Promise<boolean> | undefined = () => undefined
) {
  render(
    <>
      <button type="button">Fora do painel</button>
      <StockCommandPanel
        action="count"
        onBalance={noop}
        onClose={noop}
        onReloadList={onReloadList}
        organizationId="0199c2d0-0000-7000-8000-00000000a001"
        standalone={false}
        target={target}
        today="2026-11-03"
      />
    </>
  );
  fireEvent.change(screen.getByLabelText("Quantidade contada"), {
    target: { value: "40" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Revisar" }));
}

const outside = () => screen.getByRole("button", { name: "Fora do painel" });

async function lock(call: Call) {
  press("Confirmar contagem");
  await call.fail(NO_ANSWER);
  const alert = await screen.findByRole("alert");
  await waitFor(() => expect(document.activeElement).toBe(alert));
  return alert;
}

afterEach(() => {
  cleanup();
  rpc.getBalance.mockReset();
  rpc.inventoryCount.mockReset();
  rpc.writeOffStock.mockReset();
});

describe("a recusa sem campo", () => {
  it("leva o foco ao aviso depois que o botão de confirmar saiu", async () => {
    const call = sending();
    open();
    press("Confirmar contagem");
    await call.fail(VARIANT_GONE);

    const notice = await screen.findByText(REFUSAL);
    await waitFor(() =>
      expect(document.activeElement).toBe(notice.closest("[tabindex='-1']"))
    );
  });

  it("deixa o foco em quem foi a outro controle durante o envio", async () => {
    const call = sending(outside);
    open();
    press("Confirmar contagem");
    await call.fail(VARIANT_GONE);

    await screen.findByText(REFUSAL);
    await afterFocusTimers();
    expect(document.activeElement).toBe(outside());
  });

  it("não tira o foco do campo em que a pessoa já digita quando a releitura completa a frase", async () => {
    const call = sending();
    let finishRead: (read: boolean) => void = noop;
    const read = new Promise<boolean>((resolve) => {
      finishRead = resolve;
    });
    open(() => read);
    press("Confirmar contagem");
    await call.fail(VARIANT_GONE);
    await screen.findByText(REFUSAL);
    await afterFocusTimers();

    const field = screen.getByLabelText("Quantidade contada");
    field.focus();
    await act(async () => {
      finishRead(true);
      await read;
    });

    await screen.findByText(`${REFUSAL} Atualizamos a lista.`);
    await afterFocusTimers();
    expect(document.activeElement).toBe(field);
  });
});

describe("o resultado incerto", () => {
  it("leva o foco ao aviso, e de novo quando Tentar novamente falha outra vez", async () => {
    const call = sending();
    open();
    await lock(call);

    press("Tentar novamente");
    await call.fail(NO_ANSWER);
    const second = await screen.findByRole("alert");
    await waitFor(() => expect(document.activeElement).toBe(second));
  });

  it("deixa o foco em quem foi a outro controle durante o envio", async () => {
    const call = sending(outside);
    open();
    press("Confirmar contagem");
    await call.fail(NO_ANSWER);

    await screen.findByRole("alert");
    await afterFocusTimers();
    expect(document.activeElement).toBe(outside());
  });
});

describe("descartar a tentativa de resultado incerto", () => {
  it("Descartar esta tentativa leva o foco ao aviso, nunca ao botão destrutivo", async () => {
    const call = sending();
    open();
    const alert = await lock(call);

    press("Descartar esta tentativa");

    await screen.findByRole("button", { name: "Descartar movimento" });
    await waitFor(() => expect(document.activeElement).toBe(alert));
    await afterFocusTimers();
    expect(document.activeElement).toBe(alert);
  });

  it("Manter movimento devolve o foco a Descartar esta tentativa", async () => {
    const call = sending();
    open();
    await lock(call);
    press("Descartar esta tentativa");
    await screen.findByRole("button", { name: "Manter movimento" });

    press("Manter movimento");

    const request = await screen.findByRole("button", {
      name: "Descartar esta tentativa",
    });
    await waitFor(() => expect(document.activeElement).toBe(request));
  });

  it("Descartar movimento recomeça o formulário com o foco no primeiro campo", async () => {
    const call = sending();
    open();
    await lock(call);
    press("Descartar esta tentativa");
    await screen.findByRole("button", { name: "Descartar movimento" });

    press("Descartar movimento");

    const field = await screen.findByLabelText("Quantidade contada");
    await waitFor(() => expect(document.activeElement).toBe(field));
    expect((field as HTMLInputElement).value).not.toBe("40");
  });
});

describe("descartar com a baixa bloqueada pelo saldo relido", () => {
  const SOLD_ELSEWHERE = {
    movingAverageCost: null,
    quantity: 0,
    variantId: target.variantId,
    version: 4,
  };
  const NOT_ENOUGH = {
    code: "CONFLICT",
    data: { reason: "insufficient_stock" },
  };

  it("Descartar movimento leva o foco ao painel, porque nenhum campo aceita o foco", async () => {
    const user = userEvent.setup();
    let giveBalance: (balance: typeof SOLD_ELSEWHERE) => void = noop;
    rpc.getBalance.mockReturnValue(
      new Promise((resolve) => {
        giveBalance = resolve;
      })
    );
    const pending: Array<(error: unknown) => void> = [];
    rpc.writeOffStock.mockImplementation(() => {
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      return new Promise((_resolve, reject) => {
        pending.push(reject);
      });
    });
    const answer = (error: unknown) =>
      act(async () => {
        pending.shift()?.(error);
        await Promise.resolve();
      });
    render(
      <StockCommandPanel
        action="write_off"
        onBalance={noop}
        onClose={noop}
        onReloadList={noop}
        organizationId="0199c2d0-0000-7000-8000-00000000a001"
        standalone={false}
        target={target}
        today="2026-11-03"
      />
    );
    fireEvent.change(screen.getByLabelText("Quantidade a baixar"), {
      target: { value: "20" },
    });
    await user.click(screen.getByRole("combobox", { name: "Motivo da baixa" }));
    await user.click(await screen.findByRole("option", { name: "Avariado" }));

    fireEvent.click(screen.getByRole("button", { name: "Revisar" }));
    press("Confirmar baixa");
    await answer(NOT_ENOUGH);
    await screen.findByText(BALANCE_MOVED);

    fireEvent.click(screen.getByRole("button", { name: "Revisar" }));
    press("Confirmar baixa");
    await answer(NO_ANSWER);
    await screen.findByRole("button", { name: "Descartar esta tentativa" });
    await act(async () => {
      giveBalance(SOLD_ELSEWHERE);
      await Promise.resolve();
    });
    await screen.findByText(NOTHING_TO_WRITE_OFF);

    press("Descartar esta tentativa");
    await screen.findByRole("button", { name: "Descartar movimento" });
    press("Descartar movimento");

    const panel = await screen.findByRole("region", { name: "Baixar estoque" });
    await waitFor(() => expect(document.activeElement).toBe(panel));
    await afterFocusTimers();
    expect(document.activeElement).toBe(panel);
    expect(
      screen.queryByRole("button", { name: "Tentar novamente" })
    ).toBeNull();
  });
});

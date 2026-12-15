// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StockCommandPanel } from "./stock-command-panel";
import type { StockTarget } from "./stock-target";

const rpc = vi.hoisted(() => ({
  getBalance: vi.fn(),
  inventoryCount: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({ orpcClient: { inventory: rpc } }));
vi.mock("../lib/browser-connection", () => ({
  browserConnection: { isOnline: () => true, mayRetryRead: () => true },
}));

const ORGANIZATION_ID = "0199c2d0-0000-7000-8000-00000000a001";
const VARIANT_ID = "0199c2d0-0000-7000-8000-00000000b001";

const target: StockTarget = {
  archived: false,
  movingAverageCost: null,
  productName: "Camiseta Polaris",
  quantity: 26,
  variantId: VARIANT_ID,
  variantText: "Azul / M",
  version: 3,
};

const freshBalance = {
  movingAverageCost: null,
  quantity: 31,
  variantId: VARIANT_ID,
  version: 4,
};

const COUNT_FULL =
  "O saldo mudou depois que você abriu a contagem. Atualizamos o saldo: revise a quantidade contada e confirme de novo.";
const COUNT_SHORT =
  "O saldo mudou depois que você abriu a contagem. Revise a quantidade contada e confirme de novo.";
const COST_VERSION_FULL =
  "O saldo mudou depois que você abriu o painel. Atualizamos o saldo: revise e confirme o custo de novo.";
const COST_VERSION_SHORT =
  "O saldo mudou depois que você abriu o painel. Revise e confirme o custo de novo.";
const COST_REFUSED_FULL =
  "O Polaris não aceitou o custo: esta variante já tem custo ou está sem saldo. Atualizamos o saldo.";
const COST_REFUSED_SHORT =
  "O Polaris não aceitou o custo: esta variante já tem custo ou está sem saldo.";
const CONFLICT_FULL =
  "O estado do estoque mudou. Atualizamos o saldo; revise e tente novamente.";
const CONFLICT_SHORT = "O estado do estoque mudou. Revise e tente novamente.";
const COUNT_MOVED =
  "O saldo no sistema mudou para 31. Confira a quantidade contada e confirme de novo.";
const COST_MOVED =
  "O saldo no sistema mudou para 31. Confira o custo e confirme de novo.";

const ANY_BALANCE_UPDATE = /Atualizamos o saldo/;

const noop = () => undefined;

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(Math, "random").mockReturnValue(0.5);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  rpc.getBalance.mockReset();
  rpc.inventoryCount.mockReset();
});

function refusal(reason?: string) {
  return {
    code: "CONFLICT",
    ...(reason === undefined ? {} : { data: { reason } }),
  };
}

function open(action: "cost" | "count", onBalance: () => void = noop) {
  render(
    <StockCommandPanel
      action={action}
      onBalance={onBalance}
      onClose={noop}
      onReloadList={noop}
      organizationId={ORGANIZATION_ID}
      standalone={false}
      target={target}
      today="2026-11-03"
    />
  );
}

function confirm(action: "cost" | "count") {
  if (action === "count") {
    fireEvent.change(screen.getByLabelText("Quantidade contada"), {
      target: { value: "40" },
    });
  } else {
    fireEvent.change(screen.getByLabelText("Custo de cada unidade"), {
      target: { value: "12,00" },
    });
  }
  review(action);
}

function review(action: "cost" | "count") {
  fireEvent.click(screen.getByRole("button", { name: "Revisar" }));
  fireEvent.click(
    screen.getByRole("button", {
      name: action === "count" ? "Confirmar contagem" : "Confirmar custo",
    })
  );
}

const settle = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const GIVE_UP_MS = 1500 + 4000;

const cases = [
  {
    action: "count",
    afterRead: COUNT_MOVED,
    full: COUNT_FULL,
    reason: "inventory_version_conflict",
    short: COUNT_SHORT,
    title: "a contagem recusada por versão",
  },
  {
    action: "cost",
    afterRead: COST_MOVED,
    full: COST_VERSION_FULL,
    reason: "inventory_version_conflict",
    short: COST_VERSION_SHORT,
    title: "o custo recusado por versão",
  },
  {
    action: "cost",
    afterRead: COST_REFUSED_FULL,
    full: COST_REFUSED_FULL,
    reason: "invalid_inventory_count_input",
    short: COST_REFUSED_SHORT,
    title: "o custo não aceito",
  },
  {
    action: "count",
    afterRead: CONFLICT_FULL,
    full: CONFLICT_FULL,
    reason: undefined,
    short: CONFLICT_SHORT,
    title: "o conflito sem motivo conhecido",
  },
] as const;

describe.each(cases)("$title", ({ action, afterRead, full, reason, short }) => {
  it("perde o aviso de saldo atualizado quando a releitura falha em todas as repetições", async () => {
    rpc.inventoryCount.mockRejectedValue(refusal(reason));
    rpc.getBalance.mockRejectedValue(new TypeError("Failed to fetch"));
    open(action);
    confirm(action);

    await settle(0);
    expect(screen.getByText(full)).toBeTruthy();
    await settle(GIVE_UP_MS);

    expect(rpc.getBalance).toHaveBeenCalledTimes(3);
    expect(screen.queryByText(full)).toBeNull();
    expect(screen.getByText(short)).toBeTruthy();
    expect(screen.queryByText(ANY_BALANCE_UPDATE)).toBeNull();
  });

  it("com a releitura bem-sucedida, mantém o texto de hoje", async () => {
    rpc.inventoryCount.mockRejectedValue(refusal(reason));
    rpc.getBalance.mockResolvedValue(freshBalance);
    open(action);
    confirm(action);

    await settle(0);
    await settle(GIVE_UP_MS);

    expect(rpc.getBalance).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(short)).toBeNull();
    expect(screen.getByText(afterRead)).toBeTruthy();
  });
});

describe("a recusa que já saiu da tela", () => {
  it("editada pela pessoa: a falha da releitura não a traz de volta", async () => {
    rpc.inventoryCount.mockRejectedValue(refusal("inventory_version_conflict"));
    rpc.getBalance.mockRejectedValue(new TypeError("Failed to fetch"));
    open("count");
    confirm("count");
    await settle(0);
    expect(screen.getByText(COUNT_FULL)).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Quantidade contada"), {
      target: { value: "41" },
    });
    expect(screen.queryByText(COUNT_FULL)).toBeNull();
    await settle(GIVE_UP_MS);

    expect(rpc.getBalance).toHaveBeenCalledTimes(3);
    expect(screen.queryByText(COUNT_FULL)).toBeNull();
    expect(screen.queryByText(COUNT_SHORT)).toBeNull();
  });

  it("trocada por outra ao confirmar de novo: a falha da primeira releitura não muda a nova", async () => {
    rpc.inventoryCount.mockRejectedValue(refusal("inventory_version_conflict"));
    rpc.getBalance.mockRejectedValue(new TypeError("Failed to fetch"));
    open("count");
    confirm("count");
    await settle(1000);
    expect(screen.getByText(COUNT_FULL)).toBeTruthy();

    review("count");
    await settle(0);
    expect(rpc.inventoryCount).toHaveBeenCalledTimes(2);

    // the first read gives up at 5.5 s, the second one a second later
    await settle(GIVE_UP_MS - 1000 + 500);
    expect(screen.getByText(COUNT_FULL)).toBeTruthy();
    expect(screen.queryByText(COUNT_SHORT)).toBeNull();

    await settle(1000);
    expect(screen.queryByText(COUNT_FULL)).toBeNull();
    expect(screen.getByText(COUNT_SHORT)).toBeTruthy();
  });
});

// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render as mount,
  screen,
} from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StockCommandPanel } from "./stock-command-panel";
import type { StockTarget } from "./stock-target";

const rpc = vi.hoisted(() => ({
  getBalance: vi.fn(),
  inventoryCount: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({ orpcClient: { inventory: rpc } }));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  rpc.getBalance.mockReset();
  rpc.inventoryCount.mockReset();
});

const target: StockTarget = {
  archived: false,
  movingAverageCost: "12.000000",
  productName: "Camiseta Polaris",
  quantity: 26,
  variantId: "variant-1",
  variantText: "Azul / M",
  version: 3,
};

const noop = () => undefined;

function render(
  action: "cost" | "count" | "receive" | "write_off",
  standalone: boolean,
  from: StockTarget = target
) {
  return renderToStaticMarkup(
    <StockCommandPanel
      action={action}
      onBalance={noop}
      onClose={noop}
      onReloadList={noop}
      organizationId="org-1"
      standalone={standalone}
      target={from}
      today="2026-11-03"
    />
  );
}

const TITLE_LINE =
  'Saldo atual: 26 · custo médio <span class="whitespace-nowrap tabular-nums">R$ 12,00</span>';

describe("the write-off panel on a variant with no balance", () => {
  it("shows the block notice and no field error", () => {
    const html = render("write_off", false, { ...target, quantity: 0 });
    expect(html).toContain(
      "Não há saldo para baixar: esta variante está com saldo 0."
    );
    expect(html).not.toContain('aria-invalid="true"');
    expect(html).not.toContain('data-invalid="true"');
    expect(html).not.toContain("maior que o saldo");
  });
});

describe("the line under the title of the movement panel", () => {
  it("is left out inside the row, which already says the balance and the cost", () => {
    const html = render("write_off", false);
    expect(html).not.toContain(TITLE_LINE);
    expect(html).not.toContain("Camiseta Polaris");
    expect(html).toContain("Saldo atual: 26 unidades.");
  });

  it("names the variant, the balance and the cost when no row is above it", () => {
    const html = render("write_off", true);
    expect(html).toContain(`Camiseta Polaris · Azul / M. ${TITLE_LINE}`);
    expect(html).toContain("Saldo atual: 26 unidades.");
  });

  it("is left out of the other movements inside the row too", () => {
    expect(render("receive", false)).not.toContain(TITLE_LINE);
    expect(render("receive", true)).toContain(TITLE_LINE);
  });
});

const OPTIONAL_BADGE =
  '<span class="font-normal text-muted-foreground">Opcional</span>';
const NO_COST: StockTarget = { ...target, movingAverageCost: null };

const labelOf = (html: string, text: string) =>
  new RegExp(`<label[^>]*>${text}( ${OPTIONAL_BADGE})?</label>`).exec(html);

describe("the cost field of the movement panel", () => {
  it.each([
    ["receive", target],
    ["cost", NO_COST],
    ["count", NO_COST],
  ] as const)(
    'is %s\'s "Custo de cada unidade" with the R$ inside the field, never "(R$)" in the label',
    (action, from) => {
      const html = render(action, false, from);
      expect(labelOf(html, "Custo de cada unidade")).not.toBeNull();
      expect(html).toContain(">R$</div>");
      expect(html).not.toContain("(R$)");
      expect(html).not.toContain("Custo unitário");
    }
  );

  it("carries the Opcional badge only when counting, and the hint does not say it again", () => {
    expect(
      labelOf(render("count", false, NO_COST), "Custo de cada unidade")?.[1]
    ).toBe(` ${OPTIONAL_BADGE}`);
    expect(
      labelOf(render("cost", false, NO_COST), "Custo de cada unidade")?.[1]
    ).toBeUndefined();
    expect(
      labelOf(render("receive", false), "Custo de cada unidade")?.[1]
    ).toBeUndefined();
    expect(render("count", false, NO_COST)).toContain(
      "Vale só se a quantidade contada for maior que zero."
    );
    expect(render("count", false, NO_COST)).not.toContain("Opcional. Vale");
  });
});

describe("the note of the write-off", () => {
  it('is "Observação" with the Opcional badge, not "(opcional)" in the label', () => {
    const html = render("write_off", false);
    expect(labelOf(html, "Observação")?.[1]).toBe(` ${OPTIONAL_BADGE}`);
    expect(html).not.toContain("Observação (opcional)");
  });
});

const COUNT_ORGANIZATION_ID = "0199c2d0-0000-7000-8000-00000000a001";
const COUNT_VARIANT_ID = "0199c2d0-0000-7000-8000-00000000b001";

const freshBalance = {
  movingAverageCost: "12.000000",
  quantity: 31,
  variantId: COUNT_VARIANT_ID,
  version: 4,
};

const WITHOUT_NUMBER_TEXT =
  "O saldo mudou depois que você abriu a contagem. Atualizamos o saldo: revise a quantidade contada e confirme de novo.";
const UNREAD_BALANCE_TEXT =
  "O saldo mudou depois que você abriu a contagem. Revise a quantidade contada e confirme de novo.";
const MOVED_BALANCE_TEXT =
  "O saldo no sistema mudou para 31. Confira a quantidade contada e confirme de novo.";

function countRefusedByVersion(onBalance: () => void) {
  rpc.getBalance
    .mockRejectedValueOnce(new TypeError("Failed to fetch"))
    .mockResolvedValueOnce(freshBalance);
  return countRefused(onBalance);
}

function countRefused(onBalance: () => void) {
  rpc.inventoryCount.mockRejectedValue({
    code: "CONFLICT",
    data: { reason: "inventory_version_conflict" },
  });
  const view = mount(
    <StockCommandPanel
      action="count"
      onBalance={onBalance}
      onClose={noop}
      onReloadList={noop}
      organizationId={COUNT_ORGANIZATION_ID}
      standalone={false}
      target={{ ...target, variantId: COUNT_VARIANT_ID }}
      today="2026-11-03"
    />
  );
  fireEvent.change(screen.getByLabelText("Quantidade contada"), {
    target: { value: "40" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Revisar" }));
  fireEvent.click(screen.getByRole("button", { name: "Confirmar contagem" }));
  return view;
}

describe("the balance read after a refused movement", () => {
  it("reads again by itself when the first try fails in passing, and hands the new balance to the list", async () => {
    vi.useFakeTimers();
    const onBalance = vi.fn();
    countRefusedByVersion(onBalance);
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(rpc.getBalance).toHaveBeenCalledTimes(1);
    expect(onBalance).not.toHaveBeenCalled();

    await act(() => vi.advanceTimersByTimeAsync(2000));

    expect(rpc.getBalance).toHaveBeenCalledTimes(2);
    expect(rpc.getBalance).toHaveBeenLastCalledWith(
      { organizationId: COUNT_ORGANIZATION_ID, variantId: COUNT_VARIANT_ID },
      { signal: expect.any(AbortSignal) }
    );
    expect(onBalance).toHaveBeenCalledWith(freshBalance, null);
  });

  it("stops reading when the panel closes during the wait", async () => {
    vi.useFakeTimers();
    const onBalance = vi.fn();
    const view = countRefusedByVersion(onBalance);
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(rpc.getBalance).toHaveBeenCalledTimes(1);

    const readSignal: AbortSignal = rpc.getBalance.mock.calls[0]?.[1]?.signal;
    expect(readSignal.aborted).toBe(false);

    view.unmount();
    await act(() => vi.advanceTimersByTimeAsync(10_000));

    expect(readSignal.aborted).toBe(true);
    expect(rpc.getBalance).toHaveBeenCalledTimes(1);
    expect(onBalance).not.toHaveBeenCalled();
  });

  it("shows the balance it read again, in the refusal of the field", async () => {
    vi.useFakeTimers();
    const onBalance = vi.fn();
    countRefusedByVersion(onBalance);
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(screen.queryByText(MOVED_BALANCE_TEXT)).toBeNull();
    expect(screen.getByText(WITHOUT_NUMBER_TEXT)).toBeTruthy();

    await act(() => vi.advanceTimersByTimeAsync(2000));

    expect(screen.getByText(MOVED_BALANCE_TEXT)).toBeTruthy();
    expect(screen.queryByText(WITHOUT_NUMBER_TEXT)).toBeNull();
  });

  it("gives up after the third failure in passing: the field keeps saying to revise, without a number, and the list keeps its last read", async () => {
    vi.useFakeTimers();
    const onBalance = vi.fn();
    rpc.getBalance.mockRejectedValue(new TypeError("Failed to fetch"));
    countRefused(onBalance);

    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(rpc.getBalance).toHaveBeenCalledTimes(1);
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(rpc.getBalance).toHaveBeenCalledTimes(2);
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(rpc.getBalance).toHaveBeenCalledTimes(3);
    await act(() => vi.advanceTimersByTimeAsync(60_000));

    expect(rpc.getBalance).toHaveBeenCalledTimes(3);
    expect(onBalance).not.toHaveBeenCalled();
    expect(screen.getByText(UNREAD_BALANCE_TEXT)).toBeTruthy();
    expect(screen.queryByText(WITHOUT_NUMBER_TEXT)).toBeNull();
    expect(screen.queryByText(MOVED_BALANCE_TEXT)).toBeNull();
  });
});

describe("the title of the movement panel", () => {
  it.each([
    ["receive", "Receber estoque"],
    ["count", "Contar estoque"],
    ["cost", "Informar custo"],
    ["write_off", "Baixar estoque"],
  ] as const)(
    "is drawn once, as the name of the panel region, in %s",
    (action, title) => {
      const from =
        action === "cost" ? { ...target, movingAverageCost: null } : target;
      mount(
        <StockCommandPanel
          action={action}
          onBalance={noop}
          onClose={noop}
          onReloadList={noop}
          organizationId="org-1"
          standalone={false}
          target={from}
          today="2026-11-03"
        />
      );
      expect(screen.getAllByText(title)).toHaveLength(1);
      expect(screen.getAllByRole("region", { name: title })).toHaveLength(1);
    }
  );
});

const BALANCE_WORD = /Saldo/g;
const COST_WORD = /custo/gi;
const COUNTED_NOTICE = /^Contagem registrada/;
const UNKNOWN_COST_WORDS = /Custo desconhecido/;

describe("the success notice of a movement", () => {
  async function countedUntilSuccess(movingAverageCost: string | null) {
    rpc.inventoryCount.mockResolvedValue({
      balance: {
        movingAverageCost,
        quantity: 5,
        variantId: COUNT_VARIANT_ID,
        version: 4,
      },
      movement: { createdAt: "2026-11-03T12:00:00.000Z" },
      replayed: false,
    });
    mount(
      <StockCommandPanel
        action="count"
        onBalance={noop}
        onClose={noop}
        onReloadList={noop}
        organizationId={COUNT_ORGANIZATION_ID}
        standalone={false}
        target={{ ...target, quantity: 0, variantId: COUNT_VARIANT_ID }}
        today="2026-11-03"
      />
    );
    fireEvent.change(screen.getByLabelText("Quantidade contada"), {
      target: { value: "5" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Revisar" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar contagem" }));
    const message = await screen.findByText(COUNTED_NOTICE);
    const status = message.closest('[role="status"]');
    if (status === null) {
      throw new Error("the success notice is not a status region");
    }
    return status;
  }

  it("says the balance and the average cost once, in the support line", async () => {
    const status = await countedUntilSuccess("7.500000");
    expect(status.textContent).toContain("Contagem registrada (+5 unidades).");
    expect(status.textContent).toContain("Saldo: 5 unidades · custo médio:");
    expect(status.textContent?.match(BALANCE_WORD)).toHaveLength(1);
    expect(status.textContent?.match(/7,50/g)).toHaveLength(1);
  });

  it("never writes the word cost twice when the cost is unknown", async () => {
    const status = await countedUntilSuccess(null);
    expect(status.textContent).toContain(
      "Saldo: 5 unidades · custo médio desconhecido"
    );
    expect(status.textContent).not.toMatch(UNKNOWN_COST_WORDS);
    expect(status.textContent?.match(COST_WORD)).toHaveLength(1);
  });
});

describe("the focus after Revisar", () => {
  it("moves to the summary of the review, which has a name", () => {
    mount(
      <StockCommandPanel
        action="count"
        onBalance={noop}
        onClose={noop}
        onReloadList={noop}
        organizationId="org-1"
        standalone={false}
        target={target}
        today="2026-11-03"
      />
    );
    fireEvent.change(screen.getByLabelText("Quantidade contada"), {
      target: { value: "5" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Revisar" }));

    expect(screen.queryByRole("button", { name: "Revisar" })).toBeNull();
    const summary = screen.getByRole("region", { name: "Resumo da revisão" });
    expect(document.activeElement).toBe(summary);
    expect(summary.getAttribute("tabindex")).toBe("-1");
  });
});

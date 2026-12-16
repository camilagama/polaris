// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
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

const target: StockTarget = {
  archived: false,
  movingAverageCost: null,
  productName: "Camiseta Polaris",
  quantity: 26,
  variantId: "0199c2d0-0000-7000-8000-00000000b001",
  variantText: "Azul / M",
  version: 3,
};

const noop = () => undefined;
const onClose = vi.fn();

function press(name: string) {
  const button = screen.getByRole("button", { name });
  button.focus();
  fireEvent.click(button);
}

async function askToDiscard() {
  rpc.inventoryCount.mockImplementation(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    return Promise.reject(new Error("sem resposta"));
  });
  render(
    <StockCommandPanel
      action="count"
      onBalance={noop}
      onClose={onClose}
      onReloadList={noop}
      organizationId="0199c2d0-0000-7000-8000-00000000a001"
      standalone={false}
      target={target}
      today="2026-11-03"
    />
  );
  fireEvent.change(screen.getByLabelText("Quantidade contada"), {
    target: { value: "40" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Revisar" }));
  await act(async () => {
    press("Confirmar contagem");
    await Promise.resolve();
  });
  const alert = await screen.findByRole("alert");
  await waitFor(() => expect(document.activeElement).toBe(alert));
  press("Descartar esta tentativa");
  await within(alert).findByRole("button", { name: "Manter movimento" });
  await waitFor(() => expect(document.activeElement).toBe(alert));
  return alert;
}

afterEach(() => {
  cleanup();
  rpc.inventoryCount.mockReset();
  onClose.mockReset();
});

describe("Estoque: a pergunta de descartar o movimento", () => {
  it("Manter movimento vem antes de Descartar movimento, e o primeiro Tab cai nele", async () => {
    const user = userEvent.setup();
    const alert = await askToDiscard();

    expect(
      within(alert)
        .getAllByRole("button")
        .map((button) => button.textContent)
    ).toEqual(["Manter movimento", "Descartar movimento"]);
    await user.tab();
    expect(document.activeElement).toBe(
      within(alert).getByRole("button", { name: "Manter movimento" })
    );
  });

  it("Esc fecha a pergunta sem descartar, e o foco volta a Descartar esta tentativa", async () => {
    const user = userEvent.setup();
    const alert = await askToDiscard();
    await user.tab();
    expect(document.activeElement).toBe(
      within(alert).getByRole("button", { name: "Manter movimento" })
    );

    await user.keyboard("{Escape}");

    const request = await screen.findByRole("button", {
      name: "Descartar esta tentativa",
    });
    expect(
      screen.queryByRole("button", { name: "Descartar movimento" })
    ).toBeNull();
    expect(rpc.inventoryCount).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    await waitFor(() => expect(document.activeElement).toBe(request));
  });

  it("sem a pergunta aberta, Esc não muda o aviso", async () => {
    const user = userEvent.setup();
    const alert = await askToDiscard();
    await user.keyboard("{Escape}");
    const request = await screen.findByRole("button", {
      name: "Descartar esta tentativa",
    });
    request.focus();

    await user.keyboard("{Escape}");

    expect(document.activeElement).toBe(request);
    expect(alert.isConnected).toBe(true);
    expect(
      screen.queryByRole("button", { name: "Manter movimento" })
    ).toBeNull();
  });
});

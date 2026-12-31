// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type ComponentProps, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { hasUnsentWork } from "../lib/unsent-work";
import { StockCommandPanel } from "./stock-command-panel";
import type { StockTarget } from "./stock-target";

const rpc = vi.hoisted(() => ({
  getBalance: vi.fn(),
  inventoryCount: vi.fn(),
  writeOffStock: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({ orpcClient: { inventory: rpc } }));
vi.mock("../lib/browser-connection", () => ({
  browserConnection: { isOnline: () => true, mayRetryRead: () => false },
}));

afterEach(() => {
  cleanup();
  rpc.getBalance.mockReset();
  rpc.inventoryCount.mockReset();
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
const NO_ANSWER = new Error("sem resposta");
const ARCHIVED_NOTICE = /Produto arquivado/;
const REFUSED_BY_BALANCE = /O Polaris recusou: o saldo agora é 2\./;
const LOCAL_CHECK = /A baixa não pode ser maior que o saldo exibido/;

type Props = Partial<ComponentProps<typeof StockCommandPanel>>;

function panel(props: Props = {}) {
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

const button = (name: string) => screen.getByRole("button", { name });
const queryButton = (name: string) => screen.queryByRole("button", { name });
const press = (name: string) => fireEvent.click(button(name));
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

const settle = () =>
  act(
    () =>
      new Promise<void>((resolve) => {
        window.setTimeout(resolve, 0);
      })
  );

function review(props: Props = {}) {
  const view = render(panel(props));
  type("Quantidade contada", "40");
  press("Revisar");
  return view;
}

async function confirmWithoutAnswer(props: Props = {}) {
  rpc.inventoryCount.mockRejectedValue(NO_ANSWER);
  review(props);
  press("Confirmar contagem");
  await settle();
}

describe("os botões enquanto o movimento é enviado", () => {
  it("o botão do envio fica desligado e não há Fechar durante o envio", () => {
    rpc.inventoryCount.mockReturnValue(new Promise(() => undefined));
    review();
    press("Confirmar contagem");
    expect(button("Registrando…").hasAttribute("disabled")).toBe(true);
    expect(queryButton("Fechar")).toBeNull();
  });

  it("com o resultado incerto restam tentar de novo e descartar: sem Voltar nem Fechar", async () => {
    await confirmWithoutAnswer();
    expect(button("Tentar novamente").hasAttribute("disabled")).toBe(false);
    expect(button("Descartar esta tentativa")).toBeTruthy();
    expect(queryButton("Voltar")).toBeNull();
    expect(queryButton("Fechar")).toBeNull();
  });

  it("aberta a pergunta de descarte, o botão que a abriu sai da tela", async () => {
    await confirmWithoutAnswer();
    press("Descartar esta tentativa");
    expect(button("Descartar movimento")).toBeTruthy();
    expect(queryButton("Descartar esta tentativa")).toBeNull();
  });

  it("Esc sem pergunta aberta deixa o foco no aviso", async () => {
    await confirmWithoutAnswer();
    const notice = screen.getByRole("alert");
    notice.focus();
    fireEvent.keyDown(notice, { key: "Escape" });
    await settle();
    expect(document.activeElement).toBe(notice);
  });
});

describe("o foco do painel", () => {
  it("a recusa leva ao aviso o foco que ficou no resumo, como no toque que não foca o botão", async () => {
    rpc.inventoryCount.mockRejectedValue({ code: "BAD_REQUEST" });
    review();
    const summary = screen.getByRole("region", { name: "Resumo da revisão" });
    expect(document.activeElement).toBe(summary);
    press("Confirmar contagem");
    await settle();
    expect(document.activeElement).toBe(screen.getByRole("alert"));
  });

  it("a quantidade que abre preenchida vem selecionada, para digitar por cima", () => {
    render(panel({ action: "receive", requestedQuantity: 12 }));
    const field = screen.getByLabelText<HTMLInputElement>(
      "Quantidade recebida"
    );
    expect(document.activeElement).toBe(field);
    expect([field.selectionStart, field.selectionEnd]).toEqual([0, 2]);
  });

  it("Enter numa quantidade recusada deixa o número selecionado, com o foco já no campo", async () => {
    render(panel({ action: "receive" }));
    const field = screen.getByLabelText<HTMLInputElement>(
      "Quantidade recebida"
    );
    fireEvent.change(field, { target: { value: "0" } });
    field.setSelectionRange(1, 1);
    fireEvent.submit(field.closest("form") as HTMLFormElement);
    await settle();
    await settle();
    expect(document.activeElement).toBe(field);
    expect([field.selectionStart, field.selectionEnd]).toEqual([0, 1]);
  });

  async function writeOffRefusedByBalance(quantity: string, balance: number) {
    rpc.writeOffStock.mockRejectedValue({
      code: "CONFLICT",
      data: { reason: "insufficient_stock" },
    });
    rpc.getBalance.mockResolvedValue({
      movingAverageCost: "12.000000",
      quantity: balance,
      variantId: target.variantId,
      version: 4,
    });
    render(panel({ action: "write_off" }));
    type("Quantidade a baixar", quantity);
    const user = userEvent.setup();
    await user.click(screen.getByRole("combobox", { name: "Motivo da baixa" }));
    await user.click(await screen.findByRole("option", { name: "Avariado" }));
    press("Revisar");
    press("Confirmar baixa");
    await settle();
  }

  it("o saldo relido em zero leva o foco ao painel, porque nada mais aceita o foco", async () => {
    await writeOffRefusedByBalance("5", 0);
    await settle();
    expect(document.activeElement).toBe(
      screen.getByRole("region", { name: "Baixar estoque" })
    );
  });

  it("o campo diz a recusa do Polaris com o saldo relido, e não a conta do aparelho por cima", async () => {
    await writeOffRefusedByBalance("5", 2);
    await settle();
    expect(screen.getByText(REFUSED_BY_BALANCE)).toBeTruthy();
    expect(screen.queryByText(LOCAL_CHECK)).toBeNull();
  });
});

describe("o que foi digitado e não enviado", () => {
  it("segura a troca de versão do app enquanto o campo está mexido", () => {
    render(panel());
    expect(hasUnsentWork()).toBe(false);
    type("Quantidade contada", "40");
    expect(hasUnsentWork()).toBe(true);
    type("Quantidade contada", "");
    expect(hasUnsentWork()).toBe(false);
  });
});

describe("o aviso de produto arquivado", () => {
  it("aparece no arquivado e não no ativo", () => {
    const view = render(panel({ target: { ...target, archived: true } }));
    const region = screen.getByRole("region", { name: "Contar estoque" });
    expect(within(region).getByText(ARCHIVED_NOTICE)).toBeTruthy();
    view.unmount();
    render(panel());
    expect(screen.queryByText(ARCHIVED_NOTICE)).toBeNull();
  });
});

describe("o movimento que o Polaris já tinha", () => {
  function Balance() {
    const [said, setSaid] = useState("nada");
    return (
      <>
        <output>{said}</output>
        {panel({
          onBalance: (balance, updatedAt) =>
            setSaid(`${balance.quantity} em ${updatedAt ?? "sem data nova"}`),
        })}
      </>
    );
  }

  it.each([
    [true, "40 em sem data nova"],
    [false, "40 em 2026-11-01T12:00:00.000Z"],
  ])(
    "repetido = %s: a lista recebe o saldo com a data certa",
    async (replayed, said) => {
      rpc.inventoryCount.mockResolvedValue({
        balance: {
          movingAverageCost: "12.000000",
          quantity: 40,
          variantId: target.variantId,
          version: 4,
        },
        movement: { createdAt: "2026-11-01T12:00:00.000Z" },
        replayed,
      });
      render(<Balance />);
      type("Quantidade contada", "40");
      press("Revisar");
      press("Confirmar contagem");
      await settle();
      expect(screen.getByText(said)).toBeTruthy();
    }
  );
});

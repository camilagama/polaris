// @vitest-environment happy-dom
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LogoutDialog, UnansweredSaleDialog } from "./logout-dialog";
import type { BlockedWorkspace } from "./logout-guard";
import { BlockedPanel } from "./runtime/logout-panel";

const DISCARD_PHRASE = /Isto apaga/;
const none = () => undefined;

const workspace = (
  overrides: Partial<BlockedWorkspace> = {}
): BlockedWorkspace => ({
  attention: { items: [], waitingBehind: 0 },
  label: "Loja Centro",
  pending: 2,
  reason: "offline",
  sending: 0,
  total: 2,
  ...overrides,
});

const refusedStore = workspace({
  attention: {
    items: [
      {
        actions: ["discard"],
        blocksQueue: true,
        cause: "sku_conflict",
        code: "sku_conflict",
        commandId: "0199c2d0-0000-7000-8000-000000000101",
        detail: "x",
        kind: "product",
        redone: false,
        title: "Produto",
      },
    ],
    waitingBehind: 0,
  },
  label: "Loja Sul",
  reason: "refused",
});

function dialog(blocked: BlockedWorkspace[], busy = false) {
  return (
    <LogoutDialog
      blocked={blocked}
      busy={busy}
      onCancel={none}
      onDiscard={none}
      onRetry={none}
      onShowAttention={none}
    />
  );
}

const button = (name: string) =>
  screen.getByRole<HTMLButtonElement>("button", { name });
const press = (name: string) => {
  act(() => {
    button(name).focus();
    button(name).click();
  });
};
const confirmBox = () => screen.getByRole("group", { name: DISCARD_PHRASE });

afterEach(cleanup);

describe("Sair com trabalho não enviado em mais de uma loja", () => {
  const stores = [
    workspace({ sending: 1, total: 2 }),
    workspace({ label: "Loja Norte", sending: 2, total: 3 }),
  ];

  it("cada loja diz a sua própria quantidade", () => {
    render(dialog(stores));
    const lines = within(screen.getByRole("list"))
      .getAllByRole("listitem")
      .map((line) => line.textContent);

    expect(lines).toEqual([
      expect.stringContaining("Loja Centro: 2 alterações."),
      expect.stringContaining("Loja Norte: 3 alterações."),
    ]);
  });

  it("a confirmação soma o que já foi enviado nas duas lojas", () => {
    render(dialog(stores));
    press("Descartar e sair…");

    expect(confirmBox().textContent).toContain(
      "Isto apaga 5 alterações deste aparelho e depois encerra a sessão. 3 delas já foram enviadas"
    );
  });

  it("basta uma loja com recusa para oferecer Ver Pendências", () => {
    render(dialog([workspace(), refusedStore]));

    expect(button("Ver Pendências")).toBeTruthy();
  });
});

describe("Sair com trabalho não enviado: o que se lê e o que fica desligado", () => {
  it("o aviso é descrito pela frase do que se perde", () => {
    render(dialog([workspace()]));
    const id = screen.getByRole("alertdialog").getAttribute("aria-describedby");

    expect(document.getElementById(id ?? "")?.textContent).toBe(
      "Este aparelho guarda 2 alterações que o Polaris ainda não recebeu. Se você sair agora sem enviar, elas se perdem."
    );
  });

  it("com a saída em curso, Ver Pendências fica desligado", () => {
    render(dialog([refusedStore], true));

    expect(button("Ver Pendências").disabled).toBe(true);
  });

  it("com a saída em curso, a confirmação não deixa Descartar e sair", () => {
    const view = render(dialog([workspace()]));
    press("Descartar e sair…");
    view.rerender(dialog([workspace()], true));

    expect(button("Descartar e sair").disabled).toBe(true);
  });

  it("a caixa da confirmação pode receber o foco sem entrar na ordem do Tab", () => {
    render(dialog([workspace()]));
    press("Descartar e sair…");

    expect(confirmBox().getAttribute("tabindex")).toBe("-1");
  });

  it("enquanto sai com venda sem resposta, Sair mesmo assim não responde de novo", () => {
    const onLeave = vi.fn();
    render(<UnansweredSaleDialog busy onCancel={none} onLeave={onLeave} />);

    expect(button("Sair mesmo assim").disabled).toBe(true);
    press("Sair mesmo assim");
    expect(onLeave).not.toHaveBeenCalled();
  });
});

describe("Sair com trabalho não enviado: depois de confirmar o descarte", () => {
  /** The panel before the sign-out turns `busy` on: the queue is still being opened. */
  function openPanel() {
    const discard = vi.fn();
    render(
      <BlockedPanel
        logout={{
          blocked: [workspace()],
          busy: false,
          cancel: none,
          discard,
          message: null,
          showAttention: none,
          start: none,
        }}
      />
    );
    return { discard };
  }

  it("a confirmação fecha", () => {
    const { discard } = openPanel();
    press("Descartar e sair…");
    press("Descartar e sair");

    expect(discard).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("group", { name: DISCARD_PHRASE })).toBeNull();
    expect(button("Descartar e sair…")).toBeTruthy();
  });

  it("quem tinha usado Voltar continua com o foco na caixa do painel, não no botão de descartar", () => {
    openPanel();
    press("Descartar e sair…");
    press("Voltar");
    press("Descartar e sair…");
    press("Descartar e sair");

    const focused = document.activeElement;
    expect(focused).not.toBe(document.body);
    expect(focused?.contains(screen.getByRole("alertdialog"))).toBe(true);
  });
});

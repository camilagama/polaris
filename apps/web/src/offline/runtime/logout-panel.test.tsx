// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BlockedWorkspace } from "../logout-guard";
import type { Logout } from "./logout-control";
import { BlockedPanel } from "./logout-panel";

const refused: BlockedWorkspace = {
  attention: { items: [{}] as never, waitingBehind: 0 },
  label: "Loja Centro",
  pending: 0,
  reason: "refused",
  sending: 0,
  total: 1,
};

const logoutWith = (overrides: Partial<Logout> = {}): Logout => ({
  blocked: [refused],
  busy: false,
  cancel: vi.fn(),
  discard: vi.fn(),
  message: null,
  showAttention: vi.fn(),
  start: vi.fn(),
  ...overrides,
});

const button = (name: string) =>
  screen.getByRole<HTMLButtonElement>("button", { name });
const panelBox = () => screen.getByRole("alertdialog").parentElement;

const scrollIntoView = vi.fn();
const originalScrollIntoView = HTMLElement.prototype.scrollIntoView;

beforeEach(() => {
  scrollIntoView.mockReset();
  HTMLElement.prototype.scrollIntoView = scrollIntoView;
});

afterEach(() => {
  cleanup();
  HTMLElement.prototype.scrollIntoView = originalScrollIntoView;
});

describe("o painel de Sair fora da página de Pendências", () => {
  it("oferece Ver Pendências à tela que não diz onde está, como Aparelhos e Trocar senha", () => {
    const logout = logoutWith();
    render(<BlockedPanel logout={logout} />);

    act(() => button("Ver Pendências").click());

    expect(logout.showAttention).toHaveBeenCalledTimes(1);
  });
});

describe("o painel de Sair quando abre", () => {
  it("é trazido à vista sem rolar mais do que precisa", () => {
    render(<BlockedPanel logout={logoutWith()} />);

    expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest" });
    expect(scrollIntoView.mock.contexts[0]).toBe(panelBox());
  });

  it("a caixa pode receber o foco sem entrar na ordem do Tab", () => {
    render(<BlockedPanel logout={logoutWith()} />);

    expect(panelBox()?.getAttribute("tabindex")).toBe("-1");
  });

  it("um novo desenho da tela não toma o foco de quem foi a outro controle", () => {
    const blocked = [refused];
    const page = () => (
      <>
        <input aria-label="Senha atual" />
        <BlockedPanel logout={logoutWith({ blocked })} />
      </>
    );
    const view = render(page());
    const elsewhere = screen.getByLabelText("Senha atual");
    act(() => elsewhere.focus());

    view.rerender(page());

    expect(document.activeElement).toBe(elsewhere);
  });
});

describe("o painel de Sair com a saída em curso", () => {
  it("não deixa tentar de novo, ficar nem descartar", () => {
    render(<BlockedPanel logout={logoutWith({ busy: true })} />);

    expect(button("Tentar enviar novamente").disabled).toBe(true);
    expect(button("Ficar conectado").disabled).toBe(true);
    expect(button("Descartar e sair…").disabled).toBe(true);
  });

  it("Sair mesmo assim deixa o foco na caixa, que o botão vai ficar desligado", () => {
    const leaveAnyway = vi.fn();
    render(<BlockedPanel logout={logoutWith({ blocked: { leaveAnyway } })} />);

    act(() => {
      button("Sair mesmo assim").focus();
      button("Sair mesmo assim").click();
    });

    expect(leaveAnyway).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(panelBox());
  });
});

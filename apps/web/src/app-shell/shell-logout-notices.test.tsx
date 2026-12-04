// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { createRef, type RefObject } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BlockedWorkspace } from "../offline/logout-guard";
import type { Logout } from "../offline/runtime/logout-control";
import type { OfflineRuntime } from "../offline/runtime/offline-runtime";
import { RuntimeContext } from "../offline/runtime/runtime-context";
import { ShellLogoutNotices } from "./shell-header";

const FAILURE = "Não foi possível sair agora. Tente novamente.";
const runtime = {} as unknown as OfflineRuntime;

const workspace: BlockedWorkspace = {
  attention: { items: [], waitingBehind: 0 },
  label: "Loja Centro",
  pending: 1,
  reason: "offline",
  sending: 0,
  total: 1,
};

function logoutWith(state: Partial<Logout> = {}): Logout {
  return {
    blocked: null,
    busy: false,
    cancel: vi.fn(),
    discard: vi.fn(),
    message: null,
    showAttention: vi.fn(),
    start: vi.fn(),
    ...state,
  };
}

function Harness({
  logout,
  trigger,
  withRuntime = true,
}: {
  logout: Logout;
  trigger: RefObject<HTMLButtonElement | null>;
  withRuntime?: boolean;
}) {
  const notices = <ShellLogoutNotices logout={logout} trigger={trigger} />;
  return (
    <>
      <button ref={trigger} type="button">
        Menu da loja
      </button>
      {withRuntime ? (
        <RuntimeContext.Provider value={runtime}>
          {notices}
        </RuntimeContext.Provider>
      ) : (
        notices
      )}
    </>
  );
}

function setup(state: Partial<Logout> = {}, withRuntime = true) {
  const trigger = createRef<HTMLButtonElement>();
  const view = render(
    <Harness
      logout={logoutWith(state)}
      trigger={trigger}
      withRuntime={withRuntime}
    />
  );
  const again = (next: Partial<Logout> = {}) =>
    view.rerender(
      <Harness
        logout={logoutWith(next)}
        trigger={trigger}
        withRuntime={withRuntime}
      />
    );
  const button = screen.getByRole("button", { name: "Menu da loja" });
  return { again, button, container: view.container };
}

function strip(container: HTMLElement): HTMLElement {
  const found = container.querySelector<HTMLElement>("[data-logout-notices]");
  if (!found) {
    throw new Error("a faixa [data-logout-notices] não foi desenhada");
  }
  return found;
}

afterEach(cleanup);

describe("o foco depois de uma falha ao sair", () => {
  it("com a mensagem, o alerta aparece e o foco fica no botão do menu da loja", () => {
    const { button } = setup({ message: FAILURE });
    expect(screen.getByRole("alert").textContent).toContain(FAILURE);
    expect(document.activeElement).toBe(button);
  });

  it("sem mensagem, o foco não é movido para o botão do menu", () => {
    const { button } = setup();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.activeElement).not.toBe(button);
  });
});

describe("o diálogo do trabalho que seria perdido", () => {
  it("fechado sem sair, o foco volta ao botão do menu uma vez só", () => {
    const { again, button } = setup({ blocked: [workspace] });
    expect(screen.getByRole("alertdialog")).toBeTruthy();
    expect(document.activeElement).not.toBe(button);

    again({ blocked: null });
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(document.activeElement).toBe(button);

    button.blur();
    again({ blocked: null });
    expect(document.activeElement).not.toBe(button);
  });

  it("sem diálogo antes, mudar o estado não puxa o foco para o botão", () => {
    const { again, button } = setup();
    again({ busy: true });
    again();
    expect(document.activeElement).not.toBe(button);
  });
});

describe("sem o runtime offline", () => {
  it("não desenha a faixa, nem com mensagem", () => {
    const { container } = setup({ message: FAILURE }, false);
    expect(container.querySelector("[data-logout-notices]")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("o foco ainda vai ao botão, porque os efeitos rodam antes do retorno (comportamento atual)", () => {
    const { button } = setup({ message: FAILURE }, false);
    expect(document.activeElement).toBe(button);
  });
});

describe("a faixa fixa do aviso de Sair", () => {
  it("sem nada a dizer, o contêiner só passa os filhos (contents) e não é fixo", () => {
    const { container } = setup();
    const classes = strip(container).classList;
    expect(classes.contains("contents")).toBe(true);
    expect(classes.contains("fixed")).toBe(false);
  });

  it("com Saindo…, a faixa é fixa e o texto é um status", () => {
    const { container } = setup({ busy: true });
    const classes = strip(container).classList;
    expect(classes.contains("fixed")).toBe(true);
    expect(classes.contains("contents")).toBe(false);
    expect(screen.getByRole("status").textContent).toBe("Saindo…");
  });

  it("com mensagem de falha, a faixa é fixa", () => {
    const { container } = setup({ message: FAILURE });
    expect(strip(container).classList.contains("fixed")).toBe(true);
  });

  it("com o diálogo aberto, a faixa é fixa", () => {
    const { container } = setup({ blocked: [workspace] });
    expect(strip(container).classList.contains("fixed")).toBe(true);
  });

  it("volta a contents quando o aviso some", () => {
    const { again, container } = setup({ message: FAILURE });
    again();
    const classes = strip(container).classList;
    expect(classes.contains("contents")).toBe(true);
    expect(classes.contains("fixed")).toBe(false);
  });
});

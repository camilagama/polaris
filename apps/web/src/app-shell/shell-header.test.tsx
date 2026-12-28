// @vitest-environment happy-dom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRef, type RefObject } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SidebarProvider } from "@/ui/sidebar";
import type { CurrentOrganization } from "../lib/current-organization";
import type { Logout } from "../offline/runtime/logout-control";
import type {
  OfflineRuntime,
  RuntimeSnapshot,
} from "../offline/runtime/offline-runtime";
import { RuntimeContext } from "../offline/runtime/runtime-context";
import { ShellHeader, ShellLogoutNotices } from "./shell-header";

const FAILURE = "Não foi possível sair agora. Tente novamente.";
const MENU_BUTTON = /^Loja, conta e ajuda/;
const NEEDS_CONNECTION = /esta tela precisa de conexão/;
const STORE = { id: "loja-a", name: "Mercearia da Ana", role: "owner" };

const organization = {
  organization: STORE,
  organizationId: STORE.id,
  organizations: [STORE],
  select: () => undefined,
} as unknown as CurrentOrganization;

function runtimeWith(online: boolean): OfflineRuntime {
  const snapshot: RuntimeSnapshot = {
    bootstrapped: true,
    counts: { pending: 0, rejected: 0, sending: 0 },
    dataVersion: 0,
    expiredWhileOpen: false,
    lastSyncAt: null,
    leaseExpiresAt: null,
    legalAcceptanceRequired: false,
    online,
    organizationClosed: false,
    phase: "ready",
    reason: null,
    renewalRefused: false,
    sessionRefused: false,
    syncing: false,
  };
  return {
    getSnapshot: () => snapshot,
    subscribe: () => () => undefined,
  } as unknown as OfflineRuntime;
}

function logoutOf(message: string | null = null): Logout {
  return {
    blocked: null,
    busy: false,
    cancel: vi.fn(),
    discard: vi.fn(),
    message,
    showAttention: vi.fn(),
    start: vi.fn(),
  };
}

interface Screen {
  message?: string | null;
  online?: boolean;
  onlineOnly?: boolean;
  showChip?: boolean;
}

function Shell({
  message = null,
  onlineOnly = false,
  runtime,
  showChip,
  trigger,
}: Screen & {
  runtime: OfflineRuntime;
  trigger: RefObject<HTMLButtonElement | null>;
}) {
  const logout = logoutOf(message);
  return (
    <RuntimeContext.Provider value={runtime}>
      <SidebarProvider>
        <ShellHeader
          email="ana@exemplo.com"
          logout={logout}
          onlineOnly={onlineOnly}
          organization={organization}
          {...(showChip === undefined ? {} : { showChip })}
          trigger={trigger}
        />
        <ShellLogoutNotices logout={logout} trigger={trigger} />
        <input aria-label="Outro campo" />
      </SidebarProvider>
    </RuntimeContext.Provider>
  );
}

function draw(first: Screen = {}) {
  const trigger = createRef<HTMLButtonElement>();
  const runtime = runtimeWith(first.online ?? true);
  const view = render(<Shell {...first} runtime={runtime} trigger={trigger} />);
  return (next: Screen) =>
    view.rerender(<Shell {...next} runtime={runtime} trigger={trigger} />);
}

const menuButton = () => screen.getByRole("button", { name: MENU_BUTTON });

beforeEach(() => {
  window.localStorage.clear();
  // the menu's own reads stay on their way instead of reaching for a server
  vi.stubGlobal("fetch", () => new Promise(() => undefined));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("o que o cabeçalho traz", () => {
  it("a marca leva ao início", () => {
    draw();
    expect(
      screen.getByRole("link", { name: "Polaris" }).getAttribute("href")
    ).toBe("/");
  });

  it("o botão do cabeçalho recolhe o menu", async () => {
    const user = userEvent.setup();
    draw();
    await user.click(screen.getByRole("button", { name: "Recolher menu" }));
    expect(screen.getByRole("button", { name: "Expandir menu" })).toBeTruthy();
  });

  it("Esconder valores está no cabeçalho", () => {
    draw();
    expect(
      screen.getByRole("button", { name: "Esconder valores" })
    ).toBeTruthy();
  });

  it("o botão do menu leva o nome da loja e o menu mostra o e-mail", async () => {
    const user = userEvent.setup();
    draw();
    expect(menuButton().getAttribute("aria-label")).toBe(
      "Loja, conta e ajuda: Mercearia da Ana"
    );
    await user.click(menuButton());
    const menu = await screen.findByRole("menu");
    expect(within(menu).getByText("ana@exemplo.com")).toBeTruthy();
  });
});

describe("o estado da conexão no cabeçalho", () => {
  it("com a loja aberta, o estado é anunciado", () => {
    draw();
    expect(screen.getByRole("status").textContent).toContain(
      "Tudo sincronizado"
    );
  });

  it("quando a loja não abriu, não há estado que a contradiga", () => {
    draw({ showChip: false });
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByText("Tudo sincronizado")).toBeNull();
  });

  it("sem conexão numa tela que só funciona com ela, o estado diz isso", () => {
    draw({ online: false, onlineOnly: true });
    expect(
      screen.getByText("Sem conexão · esta tela precisa de conexão")
    ).toBeTruthy();
  });

  it("sem conexão numa tela que funciona sem ela, não pede conexão", () => {
    draw({ online: false });
    expect(screen.getByText("Sem conexão")).toBeTruthy();
    expect(screen.queryByText(NEEDS_CONNECTION)).toBeNull();
  });
});

describe("o foco quando Sair responde com uma falha", () => {
  it("a falha que chega com a tela aberta leva o foco ao botão do menu", () => {
    const again = draw();
    expect(document.activeElement).not.toBe(menuButton());
    again({ message: FAILURE });
    expect(screen.getByRole("alert").textContent).toContain(FAILURE);
    expect(document.activeElement).toBe(menuButton());
  });

  it("quem já foi a outro campo não é puxado de volta quando a tela se redesenha", () => {
    const again = draw({ message: FAILURE });
    const field = screen.getByRole("textbox", { name: "Outro campo" });
    field.focus();
    again({ message: FAILURE });
    expect(document.activeElement).toBe(field);
  });
});

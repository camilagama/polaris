// @vitest-environment happy-dom
import { act, cleanup, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PHONE_QUERY } from "../lib/breakpoints";
import { navigateInApp } from "./address";
import { App } from "./app";

const shell = vi.hoisted(() => ({
  load: { status: "loading" } as unknown,
  online: true,
  sessionOver: false,
}));

vi.mock("../lib/current-organization", () => ({
  OrganizationProvider: ({ children }: { children: ReactNode }) => children,
  useOrganizationLoad: () => ({
    billingSelfService: false,
    load: shell.load,
    mediaThumbs: false,
    reload: () => undefined,
    select: () => undefined,
  }),
}));
vi.mock("../offline/runtime/runtime-provider", () => ({
  OfflineRuntimeProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("../offline/runtime/session-ended", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("../offline/runtime/session-ended")
  >()),
  isSessionOver: () => shell.sessionOver,
  useSessionOver: () => shell.sessionOver,
}));
vi.mock("../offline/runtime/runtime-context", () => ({
  useOfflineRuntime: () => null,
  useRuntimeSnapshot: () => null,
}));
vi.mock("../offline/runtime/offline-access-expired", () => ({
  OfflineAccessGate: ({ children }: { children: ReactNode }) => children,
  useOfflineAccessExpired: () => false,
}));
vi.mock("../offline/runtime/sync-status", () => ({
  SyncStatusMenuLine: () => null,
}));
vi.mock("../offline/runtime/logout-control", () => ({
  useLogout: () => ({}),
}));
vi.mock("./shell-header", () => ({
  ShellHeader: () => null,
  ShellLogoutNotices: () => null,
}));
vi.mock("./signed-in-email", () => ({ useSignedInEmail: () => null }));
vi.mock("./closed-store-notice", () => ({
  ClosedStoreNotice: () => null,
  useClosedStoreHere: () => null,
}));
vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionOnline: () => shell.online,
}));
vi.mock("../lib/plan-read", () => ({
  planRead: { get: () => new Promise(() => undefined) },
}));
vi.mock("../home/home-page", () => ({
  HomePage: () => <p>tela do início</p>,
}));
vi.mock("../help/help-page", () => ({
  HelpPage: () => <p>tela de ajuda</p>,
}));
vi.mock("../settings/settings-screen", () => ({
  SettingsScreen: () => <p>tela de configurações</p>,
}));
vi.mock("../settings/account-screen", () => ({
  AccountScreen: () => <p>tela da conta</p>,
}));

const NOT_FOUND = "Página não encontrada";
const SESSION_TITLE = "Sua sessão acabou";
const LOADS_BY_ITSELF =
  "Esta tela precisa de conexão. Ela carrega sozinha quando a conexão voltar.";
const NEEDS_CONNECTION = /Esta tela precisa de conexão\./;

const store = { id: "loja-1", name: "Loja", role: "owner" };

function open(address: string) {
  window.history.replaceState({}, "", address);
  return render(<App />);
}

function onPhone() {
  vi.stubGlobal("matchMedia", (query: string) => ({
    addEventListener: () => undefined,
    matches: query === PHONE_QUERY,
    media: query,
    removeEventListener: () => undefined,
  }));
}

const menu = () => screen.getByRole("navigation", { name: "Principal" });
const marked = () => [
  ...document.querySelectorAll<HTMLElement>("nav [aria-current]"),
];

beforeEach(() => {
  shell.load = {
    current: store,
    organizations: [store],
    status: "ready",
  };
  shell.online = true;
  shell.sessionOver = false;
  window.sessionStorage.clear();
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState({}, "", "/");
});

describe("App: o endereço escolhe a tela e o que a casca mostra em volta dela", () => {
  it("no Início mostra a tela dele, sem o 404, e marca o Início no menu", async () => {
    open("/");
    expect(await screen.findByText("tela do início")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: NOT_FOUND })).toBeNull();
    expect(
      within(menu())
        .getByRole("link", { name: "Início" })
        .getAttribute("aria-current")
    ).toBe("page");
    expect(marked().length).toBeGreaterThan(0);
  });

  it("um endereço desconhecido mostra o 404 com o endereço pedido, sem esperar a loja e sem destino marcado", () => {
    shell.load = { status: "loading" };
    open("/nada-aqui");
    expect(screen.getByRole("heading", { name: NOT_FOUND })).toBeTruthy();
    expect(screen.getByText("/nada-aqui")).toBeTruthy();
    expect(menu()).toBeTruthy();
    expect(marked()).toEqual([]);
  });

  it("a Ajuda abre mesmo sem a loja ter aberto", async () => {
    shell.load = { status: "loading" };
    open("/ajuda");
    expect(await screen.findByText("tela de ajuda")).toBeTruthy();
  });

  it("sem conexão, a Assinatura diz que carrega sozinha e não promete guardar o que foi digitado", async () => {
    shell.online = false;
    open("/configuracoes?aba=assinatura");
    expect(await screen.findByText("tela de configurações")).toBeTruthy();
    expect(document.body.textContent).toContain(LOADS_BY_ITSELF);
  });

  it("em Aparelhos a casca não repete o aviso de sessão acabada, que a tela já dá", async () => {
    shell.sessionOver = true;
    open("/conta?aba=aparelhos");
    expect(await screen.findByText("tela da conta")).toBeTruthy();
    expect(screen.queryByRole("status", { name: SESSION_TITLE })).toBeNull();
    cleanup();

    open("/");
    expect(screen.getByRole("status", { name: SESSION_TITLE })).toBeTruthy();
  });

  it("no celular, a lista de Configurações não avisa de conexão como a primeira aba avisaria", async () => {
    shell.online = false;
    onPhone();
    open("/configuracoes");
    expect(await screen.findByText("tela de configurações")).toBeTruthy();
    expect(screen.queryByText(NEEDS_CONNECTION)).toBeNull();
    cleanup();

    open("/configuracoes?aba=formas-de-receber");
    expect(screen.getByText(NEEDS_CONNECTION)).toBeTruthy();
  });

  it("o título da aba do navegador acompanha a troca de tela", async () => {
    open("/");
    expect(document.title).toBe("Início · Polaris");
    act(() => navigateInApp("/ajuda"));
    expect(await screen.findByText("tela de ajuda")).toBeTruthy();
    expect(document.title).toBe("Ajuda e contato · Polaris");
  });
});

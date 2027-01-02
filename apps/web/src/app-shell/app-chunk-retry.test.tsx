// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { act, type ComponentType, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { navigateInApp } from "./address";
import { App } from "./app";

const chunk = vi.hoisted(() => ({
  next: null as null | (() => Promise<never>),
}));

vi.mock("./lazy-screen", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./lazy-screen")>();
  return {
    lazyScreen: (load: () => Promise<{ default: ComponentType }>) =>
      actual.lazyScreen(() => {
        const download = chunk.next;
        chunk.next = null;
        return download ? download() : load();
      }),
  };
});
vi.mock("../lib/client-errors", () => ({ reportClientError: vi.fn() }));
vi.mock("../observability/sentry", () => ({
  reportRenderError: vi.fn(),
  sentryActive: vi.fn(() => false),
}));
vi.mock("../lib/current-organization", () => ({
  OrganizationProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("../offline/runtime/runtime-provider", () => ({
  OfflineRuntimeProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("./app-shell", () => ({
  AppShell: ({ children }: { children: ReactNode }) => <main>{children}</main>,
}));
vi.mock("../home/home-page", () => ({
  HomePage: () => <p>tela do início</p>,
}));
vi.mock("../customers/customers-page", () => ({
  CustomersPage: () => <p>tela de clientes</p>,
}));
vi.mock("../settings/account-screen", () => ({
  AccountScreen: () => <p>tela da conta</p>,
}));
vi.mock("../help/help-page", () => ({
  HelpPage: () => <p>tela de ajuda</p>,
}));
vi.mock("../expenses/expenses-page", () => ({
  ExpensesPage: () => <p>tela de despesas</p>,
}));
vi.mock("../sign-in/sign-in-page", () => ({
  SignInPage: () => <p>tela de entrada</p>,
}));
vi.mock("../sign-in/sign-up-page", () => ({
  SignUpPage: () => <p>tela de criar conta</p>,
}));
vi.mock("../legal/acceptance/acceptance-page", () => ({
  AcceptancePage: () => <p>tela do aceite</p>,
}));
vi.mock("../legal/legal-app", () => ({
  LegalApp: () => <p>tela dos termos</p>,
}));
vi.mock("../organization/closed-store-page", () => ({
  ClosedStorePage: () => <p>tela da loja encerrada</p>,
}));

const PANEL = "Esta tela não abriu";
const reload = vi.fn<() => void>();

function open(address: string) {
  window.history.replaceState({}, "", address);
  return render(<App />);
}

function failNextDownload(error: Error) {
  chunk.next = () => Promise.reject(error);
}

const missingFile = () =>
  new TypeError("Failed to fetch dynamically imported module: /assets/x.js");

beforeEach(() => {
  chunk.next = null;
  reload.mockReset();
  window.sessionStorage.clear();
  vi.spyOn(window.location, "reload").mockImplementation(reload);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.history.replaceState({}, "", "/");
});

// each case opens a page of its own: a page that was downloaded once is not asked again
describe("App: Tentar novamente pede a tela outra vez", () => {
  it.each([
    ["numa tela da loja", "/", "tela do início"],
    ["na entrada", "/entrar", "tela de entrada"],
    ["no aceite", "/aceite", "tela do aceite"],
    ["numa página legal", "/termos", "tela dos termos"],
    ["na loja encerrada", "/loja-encerrada", "tela da loja encerrada"],
  ])("%s", async (_name, address, content) => {
    failNextDownload(new Error("falhou uma vez"));
    open(address);
    expect((await screen.findByRole("alert")).textContent).toContain(PANEL);

    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "Tentar novamente" }));

    expect(await screen.findByText(content)).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("App: o arquivo da tela que sumiu numa atualização recarrega a página sozinho", () => {
  it.each([
    ["numa tela da loja", "/customers"],
    ["na entrada", "/criar-conta"],
  ])("%s", async (_name, address) => {
    failNextDownload(missingFile());
    open(address);

    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("App: uma tela que não abriu", () => {
  it("não prende a seguinte, aberta dentro do app", async () => {
    failNextDownload(new Error("falhou uma vez"));
    open("/ajuda");
    expect((await screen.findByRole("alert")).textContent).toContain(PANEL);

    act(() => navigateInApp("/conta"));

    expect(await screen.findByText("tela da conta")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("App: enquanto a tela baixa", () => {
  it("Despesas mostra o desenho dela, que diz o que está sendo lido", async () => {
    chunk.next = () => new Promise<never>(() => undefined);
    open("/expenses");

    expect(await screen.findByText("Carregando as despesas…")).toBeTruthy();
  });
});

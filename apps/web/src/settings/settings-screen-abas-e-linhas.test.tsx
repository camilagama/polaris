// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const world = vi.hoisted(() => ({ phone: false, selfService: true }));

vi.mock("../lib/use-mobile", () => ({ useIsMobile: () => world.phone }));
vi.mock("../lib/current-organization", () => ({
  useCurrentOrganization: () => ({
    billingSelfService: world.selfService,
    organization: { id: "org-1", role: "owner" },
    organizationId: "org-1",
    organizations: [],
    select: () => undefined,
  }),
}));
const never = () => new Promise<never>(() => undefined);
vi.mock("../lib/plan-read", () => ({ planRead: { get: never } }));
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    paymentProfile: { list: async () => ({ profiles: [{}, {}] }) },
    publicCatalog: { setup: never },
  },
}));
vi.mock("./app-version-line", () => ({
  AppVersionLine: () => <p>linha da versão do app</p>,
}));
vi.mock("../subscription/subscription-page", () => ({
  SubscriptionPage: () => <p>tela da assinatura</p>,
}));
vi.mock("../payment-profiles/payment-profiles-page", () => ({
  PaymentProfilesPage: () => <p>tela das formas de receber</p>,
}));

const { SettingsScreen } = await import("./settings-screen");

const LIST = "/configuracoes";
const TITLE = "Configurações da loja";

const where = () => `${window.location.pathname}${window.location.search}`;

beforeEach(() => {
  world.phone = false;
  world.selfService = true;
  window.history.replaceState(null, "", LIST);
});
afterEach(cleanup);

describe("Configurações no computador e no celular: abas, linhas e versão", () => {
  it("no computador, as abas vêm na faixa, com a primeira aberta, e não há a lista do celular", async () => {
    render(<SettingsScreen />);

    expect(screen.getByRole("tab", { name: "Formas de receber" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Assinatura" })).toBeTruthy();
    expect(await screen.findByText("tela das formas de receber")).toBeTruthy();
    expect(screen.queryByRole("list", { name: TITLE })).toBeNull();
  });

  it("com a assinatura pelo app desligada, o dono não vê a aba Assinatura", () => {
    world.selfService = false;

    render(<SettingsScreen />);

    expect(screen.getByRole("tab", { name: "Formas de receber" })).toBeTruthy();
    expect(screen.queryByRole("tab", { name: "Assinatura" })).toBeNull();
  });

  it("um endereço que aponta a Assinatura abre a tela dela mesmo sem a aba liberada", async () => {
    world.selfService = false;
    window.history.replaceState(null, "", `${LIST}?aba=assinatura`);

    render(<SettingsScreen />);

    expect(await screen.findByText("tela da assinatura")).toBeTruthy();
    expect(where()).toBe(`${LIST}?aba=assinatura`);
  });

  it("no celular, o leitor de tela ouve o nome da linha e, como descrição, o estado dela", async () => {
    world.phone = true;
    render(<SettingsScreen />);
    await screen.findByText("2 formas");

    expect(screen.getByRole("list", { name: TITLE })).toBeTruthy();
    expect(
      screen.getByRole("link", {
        description: "2 formas",
        name: "Formas de receber",
      })
    ).toBeTruthy();
  });

  it("a linha com a versão do app fica ao pé da tela, depois das abas", () => {
    render(<SettingsScreen />);

    const tabs = screen.getByRole("tablist");
    const version = screen.getByText("linha da versão do app");
    expect(tabs.compareDocumentPosition(version)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    );
  });
});

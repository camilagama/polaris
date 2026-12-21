// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const world = vi.hoisted(() => ({ role: "owner" }));

vi.mock("../lib/use-mobile", () => ({ useIsMobile: () => true }));
vi.mock("../lib/current-organization", () => ({
  useCurrentOrganization: () => ({
    billingSelfService: true,
    organization: { id: "org-1", role: world.role },
    organizationId: "org-1",
    organizations: [],
    select: () => undefined,
  }),
}));
const never = () => new Promise<never>(() => undefined);
vi.mock("../lib/plan-read", () => ({ planRead: { get: never } }));
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    paymentProfile: { list: never },
    publicCatalog: { setup: never },
  },
}));
vi.mock("./app-version-line", () => ({ AppVersionLine: () => null }));
vi.mock("../subscription/subscription-page", () => ({
  SubscriptionPage: () => <p>tela da assinatura</p>,
}));
vi.mock("../catalog/public-catalog-page", () => ({
  PublicCatalogPage: () => <p>tela do catálogo</p>,
}));
vi.mock("../payment-profiles/payment-profiles-page", () => ({
  PaymentProfilesPage: () => <p>tela das formas de receber</p>,
}));
vi.mock("../data-export/data-export-page", () => ({
  DataExportPage: () => <p>tela dos seus dados</p>,
}));

const { SettingsScreen } = await import("./settings-screen");

const LIST = "/configuracoes";
const BACK = "Voltar para Configurações";

/** O que a página viu de cada clique ao chegar ao documento: a tela já o tinha tomado? */
let taken: boolean[] = [];
const onClick = (event: Event) => {
  taken.push(event.defaultPrevented);
  event.preventDefault();
};

beforeEach(() => {
  world.role = "owner";
  taken = [];
  window.history.replaceState(null, "", LIST);
  document.addEventListener("click", onClick);
});
afterEach(() => {
  document.removeEventListener("click", onClick);
  vi.restoreAllMocks();
  cleanup();
});

/** Em ordem alfabética: a ordem das linhas não é o assunto destes casos. */
const rowValues = () =>
  Array.from(document.querySelectorAll("[data-settings-row]"), (row) =>
    row.getAttribute("data-settings-row")
  ).sort();

function rowOf(value: string): HTMLElement {
  const found = document.querySelector<HTMLElement>(
    `[data-settings-row="${value}"]`
  );
  if (!found) {
    throw new Error(`sem a linha ${value}`);
  }
  return found;
}

const where = () => `${window.location.pathname}${window.location.search}`;

describe("a lista de Configurações no celular: o clique numa linha", () => {
  it("um clique comum abre a aba no lugar: a tela toma o clique, o endereço ganha a aba e a seta Voltar aparece", () => {
    render(<SettingsScreen />);
    fireEvent.click(rowOf("formas-de-receber"));
    expect(taken).toEqual([true]);
    expect(where()).toBe(`${LIST}?aba=formas-de-receber`);
    expect(screen.getByRole("link", { name: BACK })).toBeTruthy();
    expect(rowValues()).toEqual([]);
  });

  it.each([
    ["Ctrl", { ctrlKey: true }],
    ["Cmd (Meta)", { metaKey: true }],
    ["Shift", { shiftKey: true }],
    ["Alt", { altKey: true }],
    ["o botão do meio", { button: 1 }],
  ])(
    "%s e clique deixa o navegador tratar a linha como link: a tela não toma o clique e a lista fica onde está",
    (_name, init) => {
      render(<SettingsScreen />);
      fireEvent.click(rowOf("formas-de-receber"), init);
      expect(taken).toEqual([false]);
      expect(where()).toBe(LIST);
      expect(rowValues()).toContain("formas-de-receber");
      expect(screen.queryByRole("link", { name: BACK })).toBeNull();
    }
  );
});

describe("a seta Voltar de uma aba no celular", () => {
  it("um clique comum é tomado pela tela", () => {
    window.history.replaceState(null, "", `${LIST}?aba=formas-de-receber`);
    render(<SettingsScreen />);
    fireEvent.click(screen.getByRole("link", { name: BACK }));
    expect(taken).toEqual([true]);
    expect(where()).toBe(LIST);
    expect(rowValues()).toContain("formas-de-receber");
  });

  it("a aba aberta pela linha da lista volta com history.back(), sem empilhar nem trocar o endereço à mão", () => {
    render(<SettingsScreen />);
    fireEvent.click(rowOf("formas-de-receber"));
    expect(where()).toBe(`${LIST}?aba=formas-de-receber`);
    const back = vi
      .spyOn(window.history, "back")
      .mockImplementation(() => undefined);
    const push = vi.spyOn(window.history, "pushState");
    const replace = vi.spyOn(window.history, "replaceState");
    fireEvent.click(screen.getByRole("link", { name: BACK }));
    expect(taken).toEqual([true, true]);
    expect(back).toHaveBeenCalledTimes(1);
    expect(push).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
  });

  it("a aba aberta direto pelo endereço troca o endereço pela lista, sem history.back()", () => {
    window.history.replaceState(null, "", `${LIST}?aba=formas-de-receber`);
    render(<SettingsScreen />);
    const back = vi
      .spyOn(window.history, "back")
      .mockImplementation(() => undefined);
    const push = vi.spyOn(window.history, "pushState");
    const replace = vi.spyOn(window.history, "replaceState");
    fireEvent.click(screen.getByRole("link", { name: BACK }));
    expect(taken).toEqual([true]);
    expect(back).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    expect(replace).toHaveBeenCalledTimes(1);
    expect(where()).toBe(LIST);
  });

  it.each([
    ["Ctrl", { ctrlKey: true }],
    ["Cmd (Meta)", { metaKey: true }],
    ["Shift", { shiftKey: true }],
    ["Alt", { altKey: true }],
    ["o botão do meio", { button: 1 }],
  ])(
    "%s e clique deixa o navegador abrir a lista em outra aba: a aba aberta continua aqui",
    (_name, init) => {
      window.history.replaceState(null, "", `${LIST}?aba=formas-de-receber`);
      render(<SettingsScreen />);
      fireEvent.click(screen.getByRole("link", { name: BACK }), init);
      expect(taken).toEqual([false]);
      expect(where()).toBe(`${LIST}?aba=formas-de-receber`);
    }
  );
});

describe("as linhas da lista de Configurações no celular", () => {
  it("o dono com a assinatura ligada vê as cinco abas", () => {
    render(<SettingsScreen />);
    expect(rowValues()).toEqual([
      "assinatura",
      "catalogo-publico",
      "estoque",
      "formas-de-receber",
      "seus-dados",
    ]);
  });

  it("quem não é dono vê só Catálogo público, Estoque e Formas de receber", () => {
    world.role = "member";
    render(<SettingsScreen />);
    expect(rowValues()).toEqual([
      "catalogo-publico",
      "estoque",
      "formas-de-receber",
    ]);
  });
});

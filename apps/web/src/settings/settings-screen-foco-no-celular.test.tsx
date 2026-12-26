// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { navigateInApp } from "../app-shell/address";

const world = vi.hoisted(() => ({ phone: true }));

vi.mock("../lib/use-mobile", () => ({ useIsMobile: () => world.phone }));
vi.mock("../lib/current-organization", () => ({
  useCurrentOrganization: () => ({
    billingSelfService: true,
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
    paymentProfile: { list: never },
    publicCatalog: { setup: never },
  },
}));
vi.mock("./app-version-line", () => ({ AppVersionLine: () => null }));
vi.mock("../subscription/subscription-page", () => ({
  SubscriptionPage: () => <p>tela da assinatura</p>,
}));
vi.mock("../payment-profiles/payment-profiles-page", () => ({
  PaymentProfilesPage: () => <input aria-label="Nome da forma" />,
}));

const { SettingsScreen } = await import("./settings-screen");

const LIST = "/configuracoes";
const BACK = "Voltar para Configurações";
const TAB = `${LIST}?aba=formas-de-receber`;

function rowOf(value: string): HTMLElement {
  const found = document.querySelector<HTMLElement>(
    `[data-settings-row="${value}"]`
  );
  if (!found) {
    throw new Error(`sem a linha ${value}`);
  }
  return found;
}

const back = () => screen.getByRole("link", { name: BACK });

beforeEach(() => {
  world.phone = true;
  window.history.replaceState(null, "", LIST);
});
afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

/** Gira o aparelho: a janela cruza os 760 px e volta a ser de celular. */
function turnAndBack(redraw: () => void) {
  world.phone = false;
  redraw();
  world.phone = true;
  redraw();
}

describe("Configurações no celular: onde o foco fica", () => {
  it("o toque numa linha leva o foco à seta Voltar da aba aberta", () => {
    render(<SettingsScreen />);

    fireEvent.click(rowOf("formas-de-receber"));

    expect(document.activeElement).toBe(back());
  });

  it("a seta Voltar devolve o foco à linha da aba que estava aberta", () => {
    window.history.replaceState(null, "", TAB);
    render(<SettingsScreen />);

    fireEvent.click(back());

    expect(document.activeElement).toBe(rowOf("formas-de-receber"));
  });

  it("aba aberta por um aviso, sem passar pela linha: o voltar do navegador foca a linha dela", () => {
    render(<SettingsScreen />);
    act(() => navigateInApp(`${LIST}?aba=assinatura`));

    // o que o voltar do navegador faz: o endereço anterior e o popstate
    act(() => {
      window.history.replaceState(null, "", LIST);
      window.dispatchEvent(new PopStateEvent("popstate"));
    });

    expect(document.activeElement).toBe(rowOf("assinatura"));
  });

  it("girar o aparelho com a aba aberta não tira o foco do campo em que a pessoa está", async () => {
    const view = render(<SettingsScreen />);
    fireEvent.click(rowOf("formas-de-receber"));
    const field = await screen.findByRole("textbox", { name: "Nome da forma" });
    act(() => field.focus());

    turnAndBack(() => view.rerender(<SettingsScreen />));

    expect(field.isConnected).toBe(true);
    expect(document.activeElement).toBe(field);
  });

  it("girar o aparelho na lista, depois de já ter voltado, não puxa o foco de volta para a linha", () => {
    window.history.replaceState(null, "", TAB);
    const view = render(<SettingsScreen />);
    fireEvent.click(back());
    const outside = document.createElement("button");
    document.body.append(outside);
    act(() => outside.focus());

    turnAndBack(() => view.rerender(<SettingsScreen />));

    expect(rowOf("formas-de-receber")).toBeTruthy();
    expect(document.activeElement).toBe(outside);
  });

  it("trocar de aba no computador e estreitar a janela não puxa o foco para a linha da aba anterior", () => {
    world.phone = false;
    window.history.replaceState(null, "", `${LIST}?aba=assinatura`);
    const view = render(<SettingsScreen />);
    fireEvent.click(screen.getByRole("tab", { name: "Formas de receber" }));
    const outside = document.createElement("button");
    document.body.append(outside);
    act(() => outside.focus());

    world.phone = true;
    view.rerender(<SettingsScreen />);

    expect(rowOf("assinatura")).toBeTruthy();
    expect(document.activeElement).toBe(outside);
  });
});

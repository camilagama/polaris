// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type LazyScreen, lazyScreen } from "./lazy-screen";
import { ScreenTabs, type TabPanel } from "./screen-tabs";

vi.mock("../lib/client-errors", () => ({ reportClientError: vi.fn() }));

function screenOf(text: string): LazyScreen {
  const Screen = () => <p>{text}</p>;
  return Object.assign(Screen, { reset: () => undefined });
}

const PASSWORD: TabPanel = {
  Screen: screenOf("tela da senha"),
  value: "senha",
};
const DEVICES: TabPanel = {
  Screen: screenOf("tela dos aparelhos"),
  value: "aparelhos",
};
const PAYMENTS: TabPanel = {
  Screen: screenOf("tela das formas de receber"),
  value: "formas-de-receber",
};

const BACK = { href: "/configuracoes", label: "Voltar para Configurações" };

const address = () => `${window.location.pathname}${window.location.search}`;

function openAt(next: string) {
  window.history.replaceState({}, "", next);
}

function account(panels: readonly TabPanel[], reserved?: readonly string[]) {
  return (
    <ScreenTabs
      label="Minha conta"
      panels={panels}
      reserved={reserved ?? []}
      screen="account"
      title="Minha conta"
    />
  );
}

function phoneMenu() {
  return render(
    <ScreenTabs
      label="Configurações da loja"
      panels={[PAYMENTS]}
      phone={{ back: BACK, menu: <p>lista das abas</p>, showMenu: true }}
      screen="settings"
      title="Configurações da loja"
    />
  );
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  openAt("/");
});

describe("ScreenTabs: o endereço e a lista de abas", () => {
  it("quando a aba aberta deixa de existir, o endereço passa a dizer a que está na tela", () => {
    openAt("/conta?aba=senha");
    const drawn = render(account([PASSWORD, DEVICES]));
    expect(screen.getByText("tela da senha")).toBeTruthy();

    drawn.rerender(account([DEVICES]));

    expect(screen.getByText("tela dos aparelhos")).toBeTruthy();
    expect(address()).toBe("/conta?aba=aparelhos");
  });

  it("uma aba ainda sem resposta fica no lugar dela, desligada", () => {
    openAt("/conta?aba=aparelhos");
    render(account([DEVICES], ["senha"]));

    const tabs = screen.getAllByRole("tab");
    expect(tabs.map((tab) => tab.textContent)).toEqual(["Senha", "Aparelhos"]);
    expect(tabs[0]?.getAttribute("aria-busy")).toBe("true");
    expect(tabs[0]?.getAttribute("aria-disabled")).toBe("true");
    expect(tabs[1]?.getAttribute("aria-selected")).toBe("true");
  });

  it("Tentar novamente numa aba pede a tela dela outra vez", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    let downloads = 0;
    const opened = { default: () => <p>aba aberta</p> };
    const Screen = lazyScreen(() => {
      downloads += 1;
      return downloads === 1
        ? Promise.reject<typeof opened>(new Error("falhou uma vez"))
        : Promise.resolve(opened);
    });
    openAt("/conta?aba=senha");
    render(account([{ Screen, value: "senha" }]));
    await screen.findByRole("alert");

    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "Tentar novamente" }));

    expect(await screen.findByText("aba aberta")).toBeTruthy();
  });
});

describe("ScreenTabs: a lista de abas do celular", () => {
  it("não desenha a tela de nenhuma aba por baixo da lista", () => {
    openAt("/configuracoes");
    phoneMenu();

    expect(screen.getByText("lista das abas")).toBeTruthy();
    expect(screen.queryByText("tela das formas de receber")).toBeNull();
  });

  it("com a lista na tela, um endereço com aba que não existe não é reescrito", () => {
    openAt("/configuracoes?aba=xyz");
    phoneMenu();

    expect(screen.getByText("lista das abas")).toBeTruthy();
    expect(address()).toBe("/configuracoes?aba=xyz");
  });
});

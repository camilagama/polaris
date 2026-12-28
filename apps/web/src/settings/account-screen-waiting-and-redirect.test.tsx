// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { useSyncExternalStore } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

const build = vi.hoisted(() => ({ offline: true }));
const server = vi.hoisted(() => ({
  listeners: new Set<() => void>(),
  on: null as boolean | null,
}));

vi.mock("../offline/runtime/enabled", () => ({
  get OFFLINE_RUNTIME_ENABLED() {
    return build.offline;
  },
}));

vi.mock("../offline/runtime/devices-page", () => ({
  DevicesPage: () => <h2>Aparelhos deste usuário</h2>,
}));

vi.mock("../sign-in/change-password-page", () => ({
  ChangePasswordPage: () => <h2>Trocar senha</h2>,
}));

vi.mock("./settings-tabs", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./settings-tabs")>()),
  usePasswordOn: () =>
    useSyncExternalStore(
      (listener) => {
        server.listeners.add(listener);
        return () => server.listeners.delete(listener);
      },
      () => server.on
    ),
}));

import { AccountScreen } from "./account-screen";

const DEVICES = "Aparelhos deste usuário";

function open(address: string, { offline }: { offline: boolean }) {
  window.history.replaceState(null, "", address);
  build.offline = offline;
  server.on = null;
  render(<AccountScreen />);
}

function answer(on: boolean) {
  act(() => {
    server.on = on;
    for (const listener of server.listeners) {
      listener();
    }
  });
}

const tabNames = () =>
  screen.queryAllByRole("tab").map((tab) => tab.textContent);

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
});

describe("Minha conta enquanto espera a resposta sobre a senha", () => {
  it("fica no endereço da conta, sem mandar a pessoa ao Início antes de saber", () => {
    open("/conta", { offline: true });
    expect(window.location.pathname).toBe("/conta");
  });

  it("guarda o lugar das duas abas, desligadas e sem nenhuma escolhida", () => {
    open("/conta", { offline: true });
    expect(tabNames()).toEqual(["Senha", "Aparelhos"]);
    for (const tab of screen.getAllByRole("tab")) {
      expect(tab.getAttribute("aria-disabled")).toBe("true");
      expect(tab.getAttribute("aria-selected")).toBe("false");
    }
  });

  it("com o endereço em Aparelhos, lista Senha desligada e ocupada enquanto o servidor não responde", async () => {
    open("/conta?aba=aparelhos", { offline: true });
    expect(await screen.findByText(DEVICES)).toBeTruthy();
    const password = screen.getByRole("tab", { name: "Senha" });
    expect(password.getAttribute("aria-disabled")).toBe("true");
    expect(password.getAttribute("aria-busy")).toBe("true");
    expect(
      screen
        .getByRole("tab", { name: "Aparelhos" })
        .getAttribute("aria-selected")
    ).toBe("true");
  });

  it("sem o modo offline, não desenha faixa de uma aba só", () => {
    open("/conta", { offline: false });
    expect(screen.getByRole("status")).toBeTruthy();
    expect(screen.queryByRole("tablist")).toBeNull();
  });
});

describe("Minha conta sem o modo offline", () => {
  it("com a senha ligada mostra só Trocar senha, sem faixa e sem Aparelhos", async () => {
    open("/conta", { offline: false });
    answer(true);
    expect(await screen.findByText("Trocar senha")).toBeTruthy();
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(screen.queryByText(DEVICES)).toBeNull();
  });

  it("com a senha desligada não sobra aba, e o endereço passa a ser o Início", () => {
    open("/conta", { offline: false });
    answer(false);
    expect(screen.queryAllByRole("tab")).toHaveLength(0);
    expect(window.location.pathname).toBe("/");
  });
});

// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OrganizationLoad } from "../lib/current-organization-model";

const gate = vi.hoisted(() => ({
  setLoad: null as null | ((load: OrganizationLoad) => void),
  starts: 0,
}));

vi.mock("../lib/current-organization", async () => {
  const react = await import("react");
  return {
    useOrganizationLoad: () => {
      const [load, setLoad] = react.useState<OrganizationLoad>({
        message: "Sem conexão.",
        status: "error",
      });
      gate.setLoad = setLoad;
      return {
        billingSelfService: false,
        load,
        mediaThumbs: false,
        reload: () => {
          gate.starts += 1;
          setLoad({ status: "loading" });
        },
        select: () => undefined,
      };
    },
  };
});

import { OrganizationGate } from "./app-shell";

const TITLE = "O Polaris não abriu";
const failed: OrganizationLoad = { message: "Sem conexão.", status: "error" };

function Page() {
  const [count] = useState(0);
  return <p>tela {count}</p>;
}

function Outside() {
  return (
    <>
      <button type="button">Menu</button>
      <OrganizationGate>
        <Page />
      </OrganizationGate>
    </>
  );
}

const title = () => screen.getByRole("heading", { name: TITLE });
const retryButton = () =>
  screen.getByRole("button", { name: "Tentar novamente" });

function fail() {
  act(() => gate.setLoad?.(failed));
}

function tap() {
  const button = retryButton();
  button.focus();
  act(() => button.click());
}

const focus = vi.spyOn(HTMLElement.prototype, "focus");

beforeEach(() => {
  gate.starts = 0;
  focus.mockClear();
});

afterEach(cleanup);

describe("OrganizationGate: o foco depois de Tentar novamente", () => {
  it("falha de novo depois do toque: o foco vai ao título", () => {
    render(<Outside />);
    tap();
    expect(screen.queryByRole("heading", { name: TITLE })).toBeNull();
    fail();
    expect(document.activeElement).toBe(title());
  });

  it("uma terceira falha, depois de outro toque, também leva o foco ao título", () => {
    render(<Outside />);
    tap();
    fail();
    expect(document.activeElement).toBe(title());
    tap();
    fail();
    expect(gate.starts).toBe(2);
    expect(document.activeElement).toBe(title());
  });

  it("a falha da abertura, sem toque, não move o foco", () => {
    render(<Outside />);
    expect(document.activeElement).toBe(document.body);
    expect(focus).not.toHaveBeenCalled();
  });

  it("quem foi a outro controle durante a leitura fica nele", () => {
    render(<Outside />);
    tap();
    const menu = screen.getByRole("button", { name: "Menu" });
    menu.focus();
    fail();
    expect(document.activeElement).toBe(menu);
  });

  it("a leitura que dá certo mostra a tela e não chama foco nenhum a mais", () => {
    render(<Outside />);
    tap();
    focus.mockClear();
    act(() =>
      gate.setLoad?.({
        current: {
          id: "org-1",
          name: "Loja",
          role: "owner",
        } as never,
        organizations: [],
        status: "ready",
      } as never)
    );
    expect(screen.getByText("tela 0")).toBeTruthy();
    expect(focus).not.toHaveBeenCalled();
  });

  it("depois de uma leitura que deu certo, a falha seguinte sem toque não move o foco", () => {
    render(<Outside />);
    tap();
    act(() =>
      gate.setLoad?.({
        current: { id: "org-1", name: "Loja", role: "owner" } as never,
        organizations: [],
        status: "ready",
      } as never)
    );
    focus.mockClear();
    fail();
    expect(document.activeElement).toBe(document.body);
    expect(focus).not.toHaveBeenCalled();
  });
});

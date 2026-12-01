// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { REOPENED_TEXT } from "../organization/closed-store-model";
import {
  closedStoreLineText,
  rememberClosedStores,
} from "../organization/closed-stores-memory";
import { ClosedStoreLine, ReopenedNotice } from "./closed-store-line";

beforeEach(() => {
  window.localStorage.clear();
  window.history.replaceState({}, "", "/");
});

afterEach(cleanup);

describe("ClosedStoreLine", () => {
  it("sem loja encerrada lembrada não desenha nada", () => {
    const { container } = render(<ClosedStoreLine activeIds={["org-a"]} />);
    expect(container.innerHTML).toBe("");
  });

  it("nunca fala de uma loja que o servidor lista como ativa", () => {
    rememberClosedStores(window.localStorage, [
      { id: "org-a", name: "Loja Azul" },
      { id: "org-b", name: "Loja Verde" },
    ]);
    render(<ClosedStoreLine activeIds={["org-a"]} />);
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    expect(
      screen.getByText(closedStoreLineText("Loja Verde"), { exact: false })
    ).toBeTruthy();
    expect(
      screen.queryByText(closedStoreLineText("Loja Azul"), { exact: false })
    ).toBeNull();
    const link = screen.getByRole("link", {
      name: "Ver a loja encerrada Loja Verde",
    });
    expect(link.getAttribute("href")).toBe("/loja-encerrada?loja=org-b");
  });
});

describe("ClosedStoreLine com todas as lembradas ativas", () => {
  it("não desenha nada", () => {
    rememberClosedStores(window.localStorage, [
      { id: "org-a", name: "Loja Azul" },
    ]);
    const { container } = render(<ClosedStoreLine activeIds={["org-a"]} />);
    expect(container.innerHTML).toBe("");
  });
});

describe("ReopenedNotice", () => {
  it("diz que a loja reabriu e tira a marca do endereço", () => {
    window.history.replaceState({}, "", "/?reaberta=1");
    render(<ReopenedNotice />);
    expect(screen.getByRole("status").textContent).toBe(REOPENED_TEXT);
    expect(window.location.search).toBe("");
  });

  it("a marca sai e os outros parâmetros ficam", () => {
    window.history.replaceState({}, "", "/?reaberta=1&x=1");
    render(<ReopenedNotice />);
    expect(window.location.search).toBe("?x=1");
  });

  it("sem a marca não diz nada e não mexe no endereço", () => {
    window.history.replaceState({}, "", "/?x=1");
    const { container } = render(<ReopenedNotice />);
    expect(container.innerHTML).toBe("");
    expect(window.location.search).toBe("?x=1");
  });

  it("depois de dito uma vez não volta a cada desenho", () => {
    window.history.replaceState({}, "", "/?reaberta=1");
    const { rerender } = render(<ReopenedNotice />);
    expect(screen.getByRole("status")).toBeTruthy();
    rerender(<ReopenedNotice />);
    expect(screen.getByRole("status")).toBeTruthy();
    expect(window.location.search).toBe("");
  });
});

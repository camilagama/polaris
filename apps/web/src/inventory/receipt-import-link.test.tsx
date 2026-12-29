// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { receiptImportAction } from "./receipt-import-link";

const navigate = vi.hoisted(() => vi.fn());

vi.mock("../app-shell/address", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../app-shell/address")>()),
  navigateInApp: navigate,
}));
vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionOnline: () => true,
}));

const LABEL = { name: "Dar entrada por planilha" };

const action = (offline: boolean) => (
  <>{receiptImportAction(false, "owner", offline)}</>
);

/** The click as the browser sees it: `false` when the page does not follow the address by itself. */
const click = () => fireEvent.click(screen.getByRole("link", LABEL));

beforeEach(() => {
  navigate.mockReset();
});

afterEach(cleanup);

describe("Dar entrada por planilha com a cópia do aparelho mudando na tela aberta", () => {
  it("depois que a conexão cai, o toque já não navega", () => {
    const view = render(action(false));
    view.rerender(action(true));

    expect(click()).toBe(false);
    expect(navigate).not.toHaveBeenCalled();
  });

  it("depois que a conexão volta, o toque navega dentro do app", () => {
    const view = render(action(true));
    view.rerender(action(false));

    expect(click()).toBe(false);
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith("/products?importar=entrada");
  });
});

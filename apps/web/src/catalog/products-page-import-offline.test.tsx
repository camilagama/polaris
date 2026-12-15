// @vitest-environment happy-dom

import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const connection = vi.hoisted(() => ({ online: true }));

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionOnline: () => connection.online,
}));

import { ProductsHeader } from "./products-page-parts";

const REASON = "Importar planilha precisa de conexão.";
const REASON_ID = "products-import-offline-reason";
const noop = () => undefined;

function renderHeader(isOffline: boolean, onImport: () => void) {
  render(
    <ProductsHeader
      buttonRef={createRef<HTMLButtonElement>()}
      importButtonRef={createRef<HTMLButtonElement>()}
      isOffline={isOffline}
      onImport={onImport}
      onNew={noop}
      showNew
    />
  );
  return screen.getByRole("button", { name: "Importar planilha" });
}

describe("Importar planilha sem conexão", () => {
  beforeEach(() => {
    connection.online = true;
  });

  afterEach(() => {
    cleanup();
  });

  it("fica desligado e diz o motivo quando o navegador está sem conexão", async () => {
    connection.online = false;
    const onImport = vi.fn();
    const button = renderHeader(false, onImport);
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(button.getAttribute("aria-describedby")).toBe(REASON_ID);
    expect(screen.getByText(REASON).id).toBe(REASON_ID);
    await userEvent.click(button);
    expect(onImport).not.toHaveBeenCalled();
  });

  it("fica desligado e diz o motivo quando a cópia do aparelho está sem conexão", async () => {
    const onImport = vi.fn();
    const button = renderHeader(true, onImport);
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(button.getAttribute("aria-describedby")).toBe(REASON_ID);
    expect(screen.getByText(REASON).id).toBe(REASON_ID);
    await userEvent.click(button);
    expect(onImport).not.toHaveBeenCalled();
  });

  it("com conexão nos dois sinais, fica ligado, sem a frase, e o clique importa", async () => {
    const onImport = vi.fn();
    const button = renderHeader(false, onImport);
    expect(button.hasAttribute("aria-disabled")).toBe(false);
    expect(button.hasAttribute("aria-describedby")).toBe(false);
    expect(screen.queryByText(REASON)).toBeNull();
    await userEvent.click(button);
    expect(onImport).toHaveBeenCalledTimes(1);
  });
});

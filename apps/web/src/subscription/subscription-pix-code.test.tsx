// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PixWaiting } from "./subscription-waiting";

const EMV = "00020126580014br.gov.bcb.pix";
const PAGE = "https://pagamento.exemplo/abc";
const noop = () => undefined;
const writeText = vi.fn();

function show() {
  render(
    <PixWaiting
      handoff={{ emv: EMV, url: PAGE }}
      onChooseAgain={noop}
      onReread={noop}
      waitedOut={false}
    />
  );
  return screen.getByLabelText("Código Pix (copia e cola)") as HTMLInputElement;
}

async function copy() {
  await act(async () => {
    screen.getByRole("button", { name: "Copiar" }).click();
    await Promise.resolve();
  });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  writeText.mockReset().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("o código Pix de quem também recebeu a página de pagamento", () => {
  it("o campo mostra o código, e não o endereço da página", () => {
    expect(show().value).toBe(EMV);
  });

  it("o campo é só de leitura: tocar nele não abre o teclado para editar", () => {
    expect(show().readOnly).toBe(true);
  });

  it("Copiar leva o código para a área de transferência", async () => {
    show();

    await copy();

    expect(writeText).toHaveBeenCalledWith(EMV);
  });

  it("quando o navegador recusa a cópia, a tela diz para selecionar o código", async () => {
    writeText.mockRejectedValue(new Error("NotAllowedError"));
    show();

    await copy();

    expect(
      screen.getByText("Não foi possível copiar. Selecione o código e copie.")
    ).toBeTruthy();
  });
});

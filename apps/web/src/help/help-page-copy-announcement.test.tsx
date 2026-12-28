// @vitest-environment happy-dom
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SUPPORT_EMAIL } from "../lib/support-contact";
import { HelpPage } from "./help-page";

const COPIED = "E-mail copiado.";
const FAILURE = "Não foi possível copiar. Selecione o e-mail e copie.";

function mount(writeText: () => Promise<void>) {
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
  render(<HelpPage />);
  return within(screen.getByRole("region", { name: "Suporte" }));
}

const copy = async (card: ReturnType<typeof mount>) => {
  await act(async () => {
    card.getByRole("button", { name: `Copiar ${SUPPORT_EMAIL}` }).click();
    await Promise.resolve();
  });
};

describe("o que o leitor de tela ouve ao copiar um e-mail da Ajuda", () => {
  afterEach(cleanup);

  it("o sucesso é escrito numa região que já estava na página, sem a frase de falha", async () => {
    const card = mount(vi.fn().mockResolvedValue(undefined));
    const region = card.getByRole("status");
    expect(region.textContent).toBe("");

    await copy(card);

    expect(region.isConnected).toBe(true);
    expect(card.getAllByRole("status")).toEqual([region]);
    expect(region.textContent).toBe(COPIED);
    expect(screen.queryByText(FAILURE)).toBeNull();
  });

  it("a cópia que falha põe só a falha em região de status, sem dizer que copiou", async () => {
    const card = mount(vi.fn().mockRejectedValue(new Error("recusado")));

    await copy(card);

    const announced = card
      .getAllByRole("status")
      .map((region) => region.textContent)
      .filter((text) => text !== "");
    expect(announced).toEqual([FAILURE]);
    expect(screen.queryByText(COPIED)).toBeNull();
  });
});

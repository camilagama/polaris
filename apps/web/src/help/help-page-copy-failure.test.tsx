// @vitest-environment happy-dom
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SUPPORT_EMAIL } from "../lib/support-contact";
import { HelpPage } from "./help-page";

const COPIED = "E-mail copiado.";
const FAILURE = "Não foi possível copiar. Selecione o e-mail e copie.";
const HIDDEN = '[aria-hidden="true"]';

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

describe("a cópia que falha na Ajuda é anunciada", () => {
  afterEach(cleanup);

  it("escreve a falha na região de status que já estava na página, a única do cartão", async () => {
    const card = mount(vi.fn().mockRejectedValue(new Error("recusado")));
    const region = card.getByRole("status");
    expect(region.textContent).toBe("");

    await copy(card);

    expect(card.getAllByRole("status")).toEqual([region]);
    expect(region.textContent).toBe(FAILURE);
  });

  it("deixa a frase na tela e a entrega uma vez só ao leitor de tela", async () => {
    const card = mount(vi.fn().mockRejectedValue(new Error("recusado")));

    await copy(card);

    const sentences = card.getAllByText(FAILURE);
    expect(sentences.filter((node) => !node.closest(HIDDEN))).toEqual([
      card.getByRole("status"),
    ]);
    const visible = sentences.filter((node) => node.closest(HIDDEN));
    expect(visible).toHaveLength(1);
    expect(visible[0]?.classList.contains("sr-only")).toBe(false);
  });

  it("depois de um sucesso, a região diz que copiou e a frase da falha sai da tela", async () => {
    const card = mount(
      vi
        .fn()
        .mockRejectedValueOnce(new Error("recusado"))
        .mockResolvedValue(undefined)
    );
    const region = card.getByRole("status");
    await copy(card);
    expect(region.textContent).toBe(FAILURE);

    await copy(card);

    expect(card.getAllByRole("status")).toEqual([region]);
    expect(region.textContent).toBe(COPIED);
    expect(screen.queryByText(FAILURE)).toBeNull();
  });
});

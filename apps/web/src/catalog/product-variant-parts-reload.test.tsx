// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { type Dispatch, type SetStateAction, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  useSectionReload,
  type VariantReread,
  VariantSaveNotice,
  type VariantSaveOutcome,
  VariantSection,
} from "./product-variant-parts";

const TITLE = "Preço de tabela";
const CONFLICT: VariantSaveOutcome = {
  kind: "conflict",
  text: "O produto mudou.",
};
const READ_FAILED = "Não foi possível carregar as variantes.";

type SetOutcome = Dispatch<SetStateAction<VariantSaveOutcome | null>>;

/** A section as the SKU and the price ones wire it, with a read of the variants that the test answers. */
function renderSection() {
  let answer: (result: VariantReread) => void = () => undefined;
  const onReload = vi.fn(
    () =>
      new Promise<VariantReread>((resolve) => {
        answer = resolve;
      })
  );
  let setOutcome: SetOutcome = () => undefined;
  function Section() {
    const [outcome, set] = useState<VariantSaveOutcome | null>(CONFLICT);
    setOutcome = set;
    const section = useSectionReload(onReload, outcome, set);
    return (
      <VariantSection
        help="Uma frase."
        id="price"
        title={TITLE}
        titleRef={section.focus.title}
      >
        <VariantSaveNotice
          busy={section.reloading}
          onBlur={section.focus.onBlur}
          onFocus={section.focus.onFocus}
          onReload={section.reload}
          outcome={outcome}
        />
      </VariantSection>
    );
  }
  render(<Section />);
  return {
    answer: (result: VariantReread) => act(async () => answer(result)),
    onReload,
    say: (outcome: VariantSaveOutcome) => act(() => setOutcome(outcome)),
  };
}

const reloadButton = () =>
  screen.getByRole("button", { name: "Atualizar variantes" });
const title = () => screen.getByRole("heading", { name: TITLE });

afterEach(cleanup);

describe("Atualizar variantes de uma seção", () => {
  it("um segundo toque enquanto lê não pede de novo", async () => {
    const section = renderSection();

    await act(async () => reloadButton().click());
    await act(async () => reloadButton().click());

    expect(section.onReload).toHaveBeenCalledTimes(1);
  });

  it("o título da seção pode receber o foco, e o recebe de quem estava no botão que sai", async () => {
    const section = renderSection();
    expect(title().getAttribute("tabindex")).toBe("-1");

    act(() => reloadButton().focus());
    await act(async () => reloadButton().click());
    await section.answer({ ok: true });

    expect(document.activeElement).toBe(title());
  });

  it("quem saiu do botão durante a leitura não é puxado para o título", async () => {
    const section = renderSection();

    act(() => reloadButton().focus());
    await act(async () => reloadButton().click());
    act(() => reloadButton().blur());
    await section.answer({ ok: true });

    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.activeElement).toBe(document.body);
  });

  it("a leitura que dá certo não apaga o 'salvo' de um salvamento feito enquanto ela corria", async () => {
    const section = renderSection();

    await act(async () => reloadButton().click());
    section.say({ kind: "saved", text: "Preço salvo." });
    await section.answer({ ok: true });

    expect(screen.getByRole("status").textContent).toBe("Preço salvo.");
  });

  it("a falha da leitura não vai para o conflito mais novo, que não a pediu", async () => {
    const section = renderSection();

    await act(async () => reloadButton().click());
    section.say({ kind: "conflict", text: "O produto mudou de novo." });
    await section.answer({ message: READ_FAILED, ok: false });

    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("O produto mudou de novo.");
    expect(alert.textContent).not.toContain(READ_FAILED);
  });

  it("o motivo da falha não pede 'Tente novamente' em cima do botão que já faz isso", async () => {
    const section = renderSection();

    await act(async () => reloadButton().click());
    await section.answer({
      message: `${READ_FAILED} Tente novamente.`,
      ok: false,
    });

    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain(READ_FAILED);
    expect(alert.textContent).not.toContain("Tente novamente");
  });
});

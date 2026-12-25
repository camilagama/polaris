// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { WaitingLine } from "./subscription-waiting";

const TEXT = "Esta tela atualiza sozinha quando o banco aprovar.";
const noop = () => undefined;

const line = (waitedOut: boolean) => (
  <WaitingLine onReread={noop} text={TEXT} waitedOut={waitedOut} />
);

afterEach(cleanup);

describe("o foco em volta do botão Atualizar da espera", () => {
  it("a frase que recebe o foco quando o botão sai é focável no navegador, fora da ordem do Tab", () => {
    const { rerender } = render(line(true));
    const button = screen.getByRole("button", { name: "Atualizar" });
    act(() => button.focus());
    fireEvent.click(button);

    rerender(line(false));

    const sentence = screen.getByText(TEXT);
    expect(document.activeElement).toBe(sentence);
    expect(sentence.getAttribute("tabindex")).toBe("-1");
  });

  it("quem já tinha saído do botão não tem o foco puxado quando ele some", () => {
    const { rerender } = render(line(true));
    const button = screen.getByRole("button", { name: "Atualizar" });
    act(() => button.focus());
    act(() => button.blur());

    rerender(line(false));

    expect(screen.queryByRole("button", { name: "Atualizar" })).toBeNull();
    expect(document.activeElement).toBe(document.body);
  });
});

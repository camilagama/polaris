// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { createRef, useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import {
  ScreenTitle,
  TabPanelScope,
  TabTitleSlotProvider,
  TitleLine,
} from "./screen-title";

afterEach(cleanup);

describe("TitleLine: a seta Voltar", () => {
  it("entrega o link a quem pede, para a tela pôr o foco nele", () => {
    const ref = createRef<HTMLAnchorElement>();
    render(
      <TitleLine back={{ href: "/lista", label: "Voltar para a lista", ref }}>
        <ScreenTitle>Detalhe</ScreenTitle>
      </TitleLine>
    );
    ref.current?.focus();
    expect(document.activeElement).toBe(
      screen.getByRole("link", { name: "Voltar para a lista" })
    );
  });
});

/** A tab whose title goes to the line of the arrow, as in Configurações on a phone. */
function TabWithSlot() {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  return (
    <>
      <div data-testid="linha-da-seta" ref={setSlot} />
      <TabTitleSlotProvider value={slot}>
        <TabPanelScope>
          <TitleLine>
            <ScreenTitle>Assinatura</ScreenTitle>
          </TitleLine>
        </TabPanelScope>
      </TabTitleSlotProvider>
    </>
  );
}

describe("TitleLine de uma aba com o título na linha da seta", () => {
  it("sem ação, não deixa uma linha vazia ocupando lugar na tela", () => {
    const { container } = render(<TabWithSlot />);
    expect(screen.getByTestId("linha-da-seta").textContent).toBe("Assinatura");
    const line = container.querySelector("[data-title-line]");
    expect(line?.textContent).toBe("");
    expect([...(line?.classList ?? [])]).toEqual(["contents"]);
  });
});

// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { type ReactNode, useCallback, useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import {
  CardConfirming,
  PixWaiting,
  WaitingLine,
} from "./subscription-waiting";

const WAIT_TEXT = "Esta tela atualiza sozinha quando o banco aprovar.";
const WAITED_TEXT =
  "Ainda não recebemos a confirmação. Ela pode demorar alguns minutos.";
const CHOOSE_AGAIN = "Escolher outra forma de pagamento";
const CONFIRMING = "Confirmando o pagamento…";
const noop = () => undefined;

afterEach(cleanup);

function Harness({
  children,
}: {
  children: (props: { onReread: () => void; waitedOut: boolean }) => ReactNode;
}) {
  const [waitedOut, setWaitedOut] = useState(true);
  const onReread = useCallback(() => setWaitedOut(false), []);
  return <>{children({ onReread, waitedOut })}</>;
}

function pixHarness() {
  return render(
    <Harness>
      {({ onReread, waitedOut }) => (
        <PixWaiting
          handoff={{ emv: "00020126pix", url: null }}
          onChooseAgain={noop}
          onReread={onReread}
          waitedOut={waitedOut}
        />
      )}
    </Harness>
  );
}

function methodHarness() {
  return render(
    <Harness>
      {({ onReread, waitedOut }) => (
        <div>
          <WaitingLine
            onReread={onReread}
            text={WAIT_TEXT}
            waitedOut={waitedOut}
          />
          <button type="button">{CHOOSE_AGAIN}</button>
        </div>
      )}
    </Harness>
  );
}

function cardHarness() {
  return render(
    <Harness>
      {({ onReread, waitedOut }) => (
        <>
          <CardConfirming onReread={onReread} waitedOut={waitedOut} />
          <button type="button">{CHOOSE_AGAIN}</button>
        </>
      )}
    </Harness>
  );
}

function pressReread() {
  const button = screen.getByRole("button", { name: "Atualizar" });
  act(() => button.focus());
  act(() => {
    fireEvent.click(button);
  });
  if (document.activeElement === button) {
    act(() => button.blur());
  }
}

describe("a região viva da linha de espera", () => {
  it("o mesmo nó recebe a frase do prazo, e o botão fica fora dele", () => {
    const { rerender } = render(
      <WaitingLine onReread={noop} text={WAIT_TEXT} waitedOut={false} />
    );
    const region = screen.getByRole("status");
    expect(region.textContent).toBe(WAIT_TEXT);
    expect(screen.queryByRole("button", { name: "Atualizar" })).toBeNull();
    rerender(<WaitingLine onReread={noop} text={WAIT_TEXT} waitedOut />);
    expect(screen.getByRole("status")).toBe(region);
    expect(region.textContent).toBe(WAITED_TEXT);
    expect(
      region.contains(screen.getByRole("button", { name: "Atualizar" }))
    ).toBe(false);
  });

  it("no Pix, a frase do prazo entra na região que já estava na tela", () => {
    const { rerender } = render(
      <PixWaiting
        handoff={{ emv: "00020126pix", url: null }}
        onChooseAgain={noop}
        onReread={noop}
        waitedOut={false}
      />
    );
    const region = screen.getByText(WAIT_TEXT);
    rerender(
      <PixWaiting
        handoff={{ emv: "00020126pix", url: null }}
        onChooseAgain={noop}
        onReread={noop}
        waitedOut
      />
    );
    expect(screen.getByText(WAITED_TEXT)).toBe(region);
    expect(region.getAttribute("role")).toBe("status");
  });

  it("na volta do cartão a frase do cartão não é dita duas vezes e a região vazia não ocupa lugar", () => {
    const { rerender } = render(
      <CardConfirming onReread={noop} waitedOut={false} />
    );
    expect(screen.getAllByText(CONFIRMING)).toHaveLength(1);
    const regions = screen.getAllByRole("status");
    const empty = regions.find((region) => region.textContent === "");
    expect(empty).toBeDefined();
    expect(empty?.parentElement?.classList.contains("sr-only")).toBe(true);
    rerender(<CardConfirming onReread={noop} waitedOut />);
    expect(screen.getAllByRole("status")).toContain(empty);
    expect(empty?.textContent).toBe(WAITED_TEXT);
    expect(empty?.parentElement?.classList.contains("sr-only")).toBe(false);
  });
});

describe("Atualizar não perde o foco", () => {
  it("no Pix, o foco vai para a frase da espera", () => {
    pixHarness();
    pressReread();
    expect(screen.queryByRole("button", { name: "Atualizar" })).toBeNull();
    expect(document.activeElement).toBe(screen.getByText(WAIT_TEXT));
  });

  it("na espera do método, o foco vai para a frase da espera", () => {
    methodHarness();
    pressReread();
    expect(document.activeElement).toBe(screen.getByText(WAIT_TEXT));
  });

  it("na volta do cartão, o foco vai para Confirmando o pagamento…", () => {
    cardHarness();
    pressReread();
    expect(screen.queryByRole("button", { name: "Atualizar" })).toBeNull();
    expect(document.activeElement).toBe(screen.getByText(CONFIRMING));
  });

  it("o foco só se move se foi o botão que saiu: quem já está em outro controle fica nele", () => {
    const cases = [
      [pixHarness, WAIT_TEXT],
      [methodHarness, WAIT_TEXT],
      [cardHarness, CONFIRMING],
    ] as const;
    for (const [open, sentence] of cases) {
      open();
      pressReread();
      expect(document.activeElement).toBe(screen.getByText(sentence));
      cleanup();

      open();
      const reread = screen.getByRole("button", { name: "Atualizar" });
      act(() => reread.focus());
      const other = screen.getByRole("button", { name: CHOOSE_AGAIN });
      act(() => other.focus());
      act(() => {
        fireEvent.click(reread);
      });
      expect(screen.queryByRole("button", { name: "Atualizar" })).toBeNull();
      expect(document.activeElement).toBe(other);
      cleanup();

      open();
      act(() => {
        fireEvent.click(screen.getByRole("button", { name: "Atualizar" }));
      });
      expect(document.activeElement).toBe(document.body);
      cleanup();
    }
  });
});

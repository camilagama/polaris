// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { useFocusTitleWhenGone } from "../lib/use-focus-title-when-gone";
import { OfflineCopyNotice } from "./offline-copy-notice";

afterEach(cleanup);

/** The notice wired to the focus hook as the Resultado does it: the retry leaves when it is no longer offered. */
function Screen({ offered }: { offered: boolean }) {
  const focus = useFocusTitleWhenGone<HTMLHeadingElement>(offered);
  return (
    <>
      <h1 ref={focus.title} tabIndex={-1}>
        Resultado
      </h1>
      <OfflineCopyNotice
        generatedAt="2026-10-23T15:00:00.000Z"
        online={
          offered
            ? {
                onBlur: focus.onBlur,
                onFocus: focus.onFocus,
                onRetry: () => undefined,
              }
            : undefined
        }
        timezone="America/Sao_Paulo"
        waitingChanges={0}
      />
    </>
  );
}

describe("o foco quando Tentar novamente sai da tela", () => {
  it("vai para o título se ainda estava no botão", () => {
    const view = render(<Screen offered />);
    act(() => screen.getByRole("button", { name: "Tentar novamente" }).focus());

    view.rerender(<Screen offered={false} />);

    expect(document.activeElement).toBe(
      screen.getByRole("heading", { name: "Resultado" })
    );
  });

  it("não é puxado para o título quando o botão sai da tela depois", () => {
    const view = render(<Screen offered />);
    const retry = screen.getByRole("button", { name: "Tentar novamente" });
    act(() => retry.focus());
    act(() => retry.blur());

    view.rerender(<Screen offered={false} />);

    expect(
      screen.queryByRole("button", { name: "Tentar novamente" })
    ).toBeNull();
    expect(document.activeElement).toBe(document.body);
  });
});

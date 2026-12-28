// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OperationFailureNotice } from "./operation-failure-notice";
import type { OperationSubmission } from "./sale-cancellation-model";

const noop = () => undefined;

const failure = (message: string) => ({
  discardAttempt: false,
  message,
  reason: null,
  reloadDetail: false,
  unknownOutcome: false,
});

const IDLE: OperationSubmission = { phase: "idle" };
const SENDING: OperationSubmission = { phase: "submitting" };
const refused = (): OperationSubmission => ({
  failure: failure("O Polaris recusou o pedido."),
  phase: "failed",
});
const unanswered = (): OperationSubmission => ({
  confirmingDiscard: false,
  failure: failure("Sem resposta."),
  phase: "locked",
});

/** The dialog that holds the notice, and the control behind it that opened the dialog. */
const inDialog = (submission: OperationSubmission) => (
  <>
    <button type="button">Ações</button>
    <div aria-label="Cancelar venda" role="dialog" tabIndex={-1}>
      <button type="button">Confirmar</button>
      <OperationFailureNotice
        onDiscardCancel={noop}
        onDiscardConfirm={noop}
        onDiscardRequest={noop}
        submission={submission}
        warning="O cancelamento pode já ter sido registrado."
      />
    </div>
  </>
);

/** The notice moves the focus one timer after the commit. */
function runFocusTimer() {
  act(() => {
    vi.runAllTimers();
  });
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("o aviso de falha e o foco", () => {
  it("leva o foco da caixa do diálogo ao aviso da falha nova", () => {
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    const view = render(inDialog(IDLE));
    view.rerender(inDialog(SENDING));
    screen.getByRole("dialog").focus();

    view.rerender(inDialog(unanswered()));
    runFocusTimer();

    expect(document.activeElement).toBe(screen.getByRole("alert"));
  });

  it("montado já sobre uma falha, não puxa o foco de quem abriu, e leva o da falha seguinte", () => {
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    const view = render(inDialog(refused()));
    const opener = screen.getByRole("button", { name: "Ações" });
    opener.focus();
    runFocusTimer();

    expect(document.activeElement).toBe(opener);

    screen.getByRole("dialog").focus();
    view.rerender(inDialog(SENDING));
    view.rerender(inDialog(refused()));
    runFocusTimer();

    expect(document.activeElement).toBe(screen.getByRole("alert"));
  });

  it("o aviso travado não é uma parada do Tab", async () => {
    const user = userEvent.setup();
    render(inDialog(unanswered()));
    screen.getByRole("button", { name: "Descartar esta tentativa" }).focus();

    await user.tab({ shift: true });

    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Confirmar" })
    );
  });
});

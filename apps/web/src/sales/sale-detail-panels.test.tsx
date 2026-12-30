import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { OperationFailureNotice } from "./operation-failure-notice";
import {
  CANCELLATION_REASONS,
  type OperationSubmission,
} from "./sale-cancellation-model";
import { SaleIdMissing } from "./sale-id-missing";
import { OperationActions } from "./sale-operation-actions";
import { ReasonFields } from "./sale-reason-fields";
import { ReturnTable } from "./sale-return-table";

const NOOP = () => undefined;

const ROWS = [
  {
    available: 1,
    label: "Calça jeans — 42",
    position: 0,
    restocked: 0,
    returned: 1,
    sold: 2,
  },
  {
    available: 0,
    label: "Cinto",
    position: 1,
    restocked: 1,
    returned: 1,
    sold: 1,
  },
];

const renderTable = (errors: Parameters<typeof ReturnTable>[0]["errors"]) =>
  renderToStaticMarkup(
    <ReturnTable
      draft={{
        lines: [
          {
            available: 1,
            label: "Calça jeans — 42",
            position: 0,
            restocked: "",
            restockedTouched: false,
            returned: "5",
          },
        ],
        reasonCode: "",
        reasonNote: "",
      }}
      errors={errors}
      onRestocked={NOOP}
      onReturned={NOOP}
      rows={ROWS}
    />
  );

const READINGS_OPEN_ITEM =
  /Vendido <span[^>]*>2<\/span> · já devolvido <span[^>]*>1<\/span> · disponível <span[^>]*>1<\/span>/;
const READINGS_CLOSED_ITEM =
  /Vendido <span[^>]*>1<\/span> · já devolvido <span[^>]*>1<\/span> · já voltou ao estoque <span[^>]*>1<\/span> · disponível <span[^>]*>0<\/span>/;
const NOTE_LABEL_PLAIN = />Observação <\/label>/;
const NOTE_LABEL_WITH_SEAL = />Observação <span/;

describe("ReturnTable", () => {
  it("writes the readings of each item in one line, with what is zero left out", () => {
    const html = renderTable({ lines: {} });
    expect(html).toContain("Calça jeans — 42");
    expect(html).toMatch(READINGS_OPEN_ITEM);
    expect(html).toMatch(READINGS_CLOSED_ITEM);
    expect(html).not.toContain("Já devolvido");
  });

  it("gives each field the item and the most that can be returned, and no field where nothing can", () => {
    const html = renderTable({ lines: {} });
    expect(html).toContain(
      'aria-label="Devolver agora: Calça jeans — 42 (até 1)"'
    );
    expect(html).toContain('aria-label="Volta ao estoque: Calça jeans — 42"');
    expect(html).not.toContain('aria-label="Devolver agora: Cinto');
    expect(html.split("Devolver agora</label>")).toHaveLength(2);
  });

  it("ties a line's error to its field and says the error of the whole table as an alert", () => {
    const html = renderTable({
      items: "Informe ao menos uma quantidade.",
      lines: { 0: { returned: "Só resta 1 para devolver." } },
    });
    expect(html).toContain('aria-describedby="sale-return-0-returned-error"');
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain('id="sale-return-0-returned-error"');
    expect(html).toContain("Só resta 1 para devolver.");
    expect(html).toContain("Informe ao menos uma quantidade.");
    expect(html.match(/role="alert"/g)).toHaveLength(2);
  });
});

const renderReason = (reasonCode: string, note?: string) =>
  renderToStaticMarkup(
    <ReasonFields
      errors={note ? { note } : {}}
      legend="Motivo do cancelamento"
      noteCounter="0/500"
      onNoteChange={NOOP}
      onReasonChange={NOOP}
      prefix="sale-cancel"
      reasonCode={reasonCode}
      reasonNote=""
      reasons={CANCELLATION_REASONS}
    />
  );

const REASON_SEAL = /Motivo <span[^>]*>Opcional<\/span>/;
const NOTE_SEAL = /Observação <span[^>]*>Opcional<\/span>/;

describe("ReasonFields", () => {
  it("starts on 'Sem motivo informado', with no note to write", () => {
    const html = renderReason("");
    expect(html).toContain("Motivo do cancelamento");
    expect(html).not.toContain("Motivo do cancelamento (opcional)");
    expect(html).toContain("Sem motivo informado");
    expect(html).not.toContain("sale-cancel-note");
    expect(html).not.toContain("Motivo (opcional)");
    expect(html).toMatch(REASON_SEAL);
  });

  it("puts the same 'Opcional' seal on the note of a reason that is not 'Outro'", () => {
    const html = renderReason("entry_error");
    expect(html).toMatch(NOTE_SEAL);
    expect(html).not.toContain("Observação (opcional)");
  });

  it("keeps the label of the note and says in its help line that 'Outro' needs it", () => {
    const other = renderReason("other", "Escreva a observação.");
    const optional = renderReason("entry_error");
    expect(other).toMatch(NOTE_LABEL_PLAIN);
    expect(optional).toMatch(NOTE_LABEL_WITH_SEAL);
    expect(other).not.toContain("(obrigatória");
    expect(other).toContain("Obrigatória para Outro.");
    expect(optional).not.toContain("Obrigatória para Outro.");
    expect(other).not.toMatch(NOTE_SEAL);
  });

  it("asks for the note of 'Outro' and reads its counter and its error", () => {
    const html = renderReason("other", "Escreva a observação.");
    expect(html).toContain(
      'aria-describedby="sale-cancel-note-error sale-cancel-note-required sale-cancel-note-hint"'
    );
    expect(html).toContain("0/500");
    expect(html).toContain("Escreva a observação.");
  });
});

const failure = {
  discardAttempt: false,
  message: "Não foi possível confirmar se o cancelamento foi registrado.",
  reason: null,
  reloadDetail: false,
  unknownOutcome: true,
};

const renderFailure = (submission: OperationSubmission) =>
  renderToStaticMarkup(
    <OperationFailureNotice
      onDiscardCancel={NOOP}
      onDiscardConfirm={NOOP}
      onDiscardRequest={NOOP}
      submission={submission}
      warning="O cancelamento pode já ter sido registrado."
    />
  );

describe("OperationFailureNotice", () => {
  it("says nothing while idle", () => {
    expect(renderFailure({ phase: "idle" })).toBe("");
  });

  it("offers to discard a locked attempt, and asks again before discarding", () => {
    const first = renderFailure({
      confirmingDiscard: false,
      failure,
      phase: "locked",
    });
    expect(first).toContain('role="alert"');
    expect(first).toContain("Descartar esta tentativa");
    expect(first).not.toContain("Manter tentativa");

    const second = renderFailure({
      confirmingDiscard: true,
      failure,
      phase: "locked",
    });
    expect(second).toContain("O cancelamento pode já ter sido registrado.");
    expect(second).toContain("Descartar tentativa");
    expect(second).toContain("Manter tentativa");
    expect(second).not.toContain("Voltar");
  });
});

describe("SaleIdMissing", () => {
  it("sends to the history, without a field for an identifier", () => {
    for (const kind of ["absent", "invalid"] as const) {
      const html = renderToStaticMarkup(<SaleIdMissing param={{ kind }} />);
      expect(html).toContain('href="/sales/history"');
      expect(html).not.toContain("<input");
    }
    expect(
      renderToStaticMarkup(<SaleIdMissing param={{ kind: "invalid" }} />)
    ).toContain("Este endereço não aponta para uma venda.");
  });
});

const renderActions = (
  step: { confirming: boolean; locked: boolean; retrying?: boolean },
  destructive = true
) =>
  renderToStaticMarkup(
    <OperationActions
      closeLabel="Não cancelar"
      confirming={step.confirming}
      confirmLabel="Confirmar cancelamento"
      destructive={destructive}
      locked={step.locked}
      onBack={NOOP}
      onClose={NOOP}
      onConfirm={NOOP}
      onReview={NOOP}
      online
      retrying={step.retrying ?? false}
      reviewLabel="Revisar cancelamento"
      submitting={false}
    />
  );
const DESTRUCTIVE = "bg-destructive/10";
const INK = "bg-primary ";
const GHOST_BACK = /hover:bg-accent[^>]*>Voltar</;
const buttonsOf = (html: string) => html.match(/<button[^>]*>/g) ?? [];
const inkButtonsOf = (html: string) =>
  buttonsOf(html).filter((button) => button.includes(INK));
const DESTRUCTIVE_CONFIRM = /bg-destructive\/10[^>]*>Confirmar cancelamento</;

describe("OperationActions", () => {
  it("has no destructive button while the draft is edited", () => {
    const html = renderActions({ confirming: false, locked: false });
    expect(html).toContain("Revisar cancelamento");
    expect(html).toContain("Não cancelar");
    expect(html).not.toContain("Confirmar cancelamento");
    expect(html).not.toContain(DESTRUCTIVE);
  });

  it("puts the destructive confirm on the last step, with a way back", () => {
    const html = renderActions({ confirming: true, locked: false });
    expect(html).toMatch(DESTRUCTIVE_CONFIRM);
    expect(html).toContain("Voltar");
    // a locked attempt only goes on (the same request) or is discarded in the notice above
    expect(renderActions({ confirming: true, locked: true })).not.toContain(
      "Voltar"
    );
  });

  it("has exactly one ink button on each step that is not destructive, and none on a destructive confirm", () => {
    const editing = { confirming: false, locked: false };
    const confirming = { confirming: true, locked: false };
    const retrying = { confirming: true, locked: true, retrying: true };
    for (const step of [editing, confirming, retrying]) {
      expect(inkButtonsOf(renderActions(step, false))).toHaveLength(1);
    }
    expect(inkButtonsOf(renderActions(editing, true))).toHaveLength(1);
    expect(inkButtonsOf(renderActions(confirming, true))).toHaveLength(0);
    expect(inkButtonsOf(renderActions(retrying, true))).toHaveLength(1);
  });

  it("puts the main button last on every step, as the footer of a form does", () => {
    const labelsOf = (html: string) =>
      [...html.matchAll(/<button[^>]*>([^<]*)</g)].map((match) => match[1]);
    expect(
      labelsOf(renderActions({ confirming: false, locked: false }))
    ).toEqual(["Não cancelar", "Revisar cancelamento"]);
    expect(
      labelsOf(renderActions({ confirming: true, locked: false }))
    ).toEqual(["Voltar", "Confirmar cancelamento"]);
    expect(labelsOf(renderActions({ confirming: true, locked: true }))).toEqual(
      ["Confirmar cancelamento"]
    );
  });

  it("returns the buttons as direct children, with no wrapper of their own", () => {
    expect(
      renderActions({ confirming: false, locked: false }).startsWith("<button")
    ).toBe(true);
  });

  it("makes Voltar the ghost button, with no outline", () => {
    const last = renderActions({ confirming: true, locked: false });
    expect(last).toMatch(GHOST_BACK);
    expect(last).not.toContain("bg-card");
  });

  it("sends the same command again from a locked cancellation as the main action, not a destructive one", () => {
    const html = renderActions({
      confirming: true,
      locked: true,
      retrying: true,
    });
    expect(html).toContain("Confirmar cancelamento");
    expect(html).not.toContain(DESTRUCTIVE);
  });

  it("keeps the destructive confirm of a first send, which is in flight and locked but not a retry", () => {
    expect(
      renderActions({ confirming: true, locked: true, retrying: false })
    ).toMatch(DESTRUCTIVE_CONFIRM);
  });

  it("keeps the confirm of a return as the main action, not a destructive one", () => {
    expect(
      renderActions({ confirming: true, locked: false }, false)
    ).not.toContain(DESTRUCTIVE);
  });
});

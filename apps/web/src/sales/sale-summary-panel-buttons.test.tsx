// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps, FormEvent } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  failSubmission,
  idleSubmission,
  type SaleEvaluation,
  type SaleSummary,
  type SubmissionState,
} from "./sale-form-model";
import type { SplitBalance } from "./sale-split-model";
import { SubmitBar, SummaryPanel } from "./sale-summary-panel";

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

const NOOP = () => undefined;
const REFRESH = "Atualizar e revisar a venda";
const KEEP = "Guardar esta venda neste aparelho";
const CONFIRMING = /Confirmando|Registrando|Enviando/;

const evaluation = {
  dateText: "agora",
  errors: {},
  feePreview: null,
  methodChosen: false,
  methodText: "",
  occurredAtOverride: null,
  profileChosen: false,
  profileText: "",
  split: null,
} as unknown as SaleEvaluation;

const refused = (refreshData: boolean) =>
  ({
    failure: {
      discardAttempt: false,
      entry: null,
      message: "A venda foi recusada.",
      refreshData,
    },
    phase: "failed",
  }) as unknown as SubmissionState;

function panel(overrides: Partial<ComponentProps<typeof SummaryPanel>>) {
  return (
    <SummaryPanel
      errors={{}}
      evaluation={evaluation}
      offline={false}
      onDiscardCancel={NOOP}
      onDiscardConfirm={NOOP}
      onDiscardRequest={NOOP}
      onKeepOnDevice={undefined}
      onRefresh={NOOP}
      showRequired={false}
      submission={idleSubmission}
      summary={null}
      {...overrides}
    />
  );
}

const SUMMARY: SaleSummary = {
  lines: [],
  rows: [
    {
      key: "subtotal",
      label: "Subtotal",
      tone: "normal",
      value: "R$ 120,00",
    },
    {
      key: "discount",
      label: "Desconto",
      tone: "discount",
      value: "− R$ 30,00",
    },
    {
      key: "total-due",
      label: "Total devido",
      tone: "total",
      value: "R$ 90,00",
    },
  ],
  totalDue: "R$ 90,00",
};

function bar(overrides: Partial<ComponentProps<typeof SubmitBar>> = {}) {
  return (
    <SubmitBar
      balance={null}
      offline={false}
      submission={idleSubmission}
      summary={SUMMARY}
      {...overrides}
    />
  );
}

const barText = () =>
  document.querySelector("[data-submit-bar]")?.textContent ?? "";

afterEach(cleanup);

describe("a recusa ao confirmar, no Resumo", () => {
  it("oferece Atualizar e revisar a venda, e o botão atualiza", async () => {
    const user = userEvent.setup();
    const onRefresh = vi.fn();
    render(panel({ onRefresh, submission: refused(true) }));
    await user.click(screen.getByRole("button", { name: REFRESH }));
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it("não oferece atualizar quando a recusa não pede os dados de novo", () => {
    render(panel({ submission: refused(false) }));
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(screen.queryByRole("button", { name: REFRESH })).toBeNull();
  });
});

describe("Esc na venda não confirmada, sem a pergunta de descartar aberta", () => {
  it("deixa o foco onde está e não mexe na venda", async () => {
    const user = userEvent.setup();
    const onDiscardCancel = vi.fn();
    render(
      panel({
        onDiscardCancel,
        onKeepOnDevice: NOOP,
        submission: failSubmission(new Error("sem resposta"), []),
      })
    );
    const keep = screen.getByRole("button", { name: KEEP });
    await act(async () => {
      await new Promise((resolve) => window.setTimeout(resolve, 0));
    });
    keep.focus();
    await user.keyboard("{Escape}");
    await act(async () => {
      await new Promise((resolve) => window.setTimeout(resolve, 0));
    });
    expect(document.activeElement).toBe(keep);
    expect(onDiscardCancel).not.toHaveBeenCalled();
  });
});

describe("a venda em envio não é enviada de novo", () => {
  it.each([
    ["no Resumo", () => panel({ submission: { phase: "submitting" } })],
    ["na barra de baixo", () => bar({ submission: { phase: "submitting" } })],
  ])("o botão %s fica desligado", async (_where, element) => {
    const user = userEvent.setup();
    const submitted = vi.fn((event: FormEvent) => event.preventDefault());
    render(<form onSubmit={submitted}>{element()}</form>);
    const button = screen.getByRole<HTMLButtonElement>("button", {
      name: CONFIRMING,
    });
    await user.click(button);
    expect(button.disabled).toBe(true);
    expect(submitted).not.toHaveBeenCalled();
  });
});

describe("a barra de baixo", () => {
  it("mostra o total devido, não o subtotal nem o desconto", () => {
    render(bar());
    expect(barText()).toContain("90,00");
    expect(barText()).not.toContain("120,00");
    expect(barText()).not.toContain("30,00");
  });

  it("com as partes fechando o total, não mostra linha de diferença", () => {
    render(
      bar({
        balance: { kind: "closed", text: "Fechou: R$ 90,00" } as SplitBalance,
      })
    );
    expect(barText()).toContain("90,00");
    expect(barText()).not.toContain("Fechou");
  });

  it("com as partes abaixo do total, diz quanto falta", () => {
    render(
      bar({
        balance: { kind: "short", text: "Falta R$ 10,00" } as SplitBalance,
      })
    );
    expect(barText()).toContain("Falta R$ 10,00");
  });
});

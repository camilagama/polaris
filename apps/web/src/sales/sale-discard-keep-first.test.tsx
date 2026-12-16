// @vitest-environment happy-dom
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useCallback, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OperationSubmission } from "./sale-cancellation-model";
import {
  cancelDiscard,
  failSubmission,
  requestDiscard,
  type SaleEvaluation,
  type SubmissionState,
} from "./sale-form-model";

const cancelSale = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    sale: { cancel: (input: unknown) => cancelSale(input) },
  },
}));

const { SaleCancelPanel } = await import("./sale-cancel-panel");
const { SummaryPanel } = await import("./sale-summary-panel");
const { OperationFailureNotice } = await import("./operation-failure-notice");

const REASON_FIELD = /Motivo/;
const SALE_ID = "00000000-0000-4000-8000-000000000072";
const onClose = vi.fn();
const onDiscardConfirm = vi.fn();

const evaluation = {
  dateText: "agora",
  errors: {},
  feePreview: null,
  methodText: "Pix",
  profileText: "Sem perfil",
  summary: null,
} as unknown as SaleEvaluation;

const noop = () => undefined;

function names(container: HTMLElement): string[] {
  return within(container)
    .getAllByRole("button")
    .map((button) => button.textContent ?? "");
}

beforeEach(() => {
  cancelSale.mockReset();
  onClose.mockReset();
  onDiscardConfirm.mockReset();
});

afterEach(cleanup);

describe("Cancelar venda: a pergunta de descartar a tentativa", () => {
  async function askToDiscard(user: ReturnType<typeof userEvent.setup>) {
    cancelSale.mockRejectedValueOnce(new TypeError("network"));
    render(
      <SaleCancelPanel
        finalFocus={undefined}
        onClose={onClose}
        onSaleChanged={noop}
        open
        organizationId="loja-a"
        saleId={SALE_ID}
        saleItemCount={2}
      />
    );
    await user.click(
      await screen.findByRole("combobox", { name: REASON_FIELD })
    );
    await user.click(
      await screen.findByRole("option", { name: "Erro de lançamento" })
    );
    await user.click(
      screen.getByRole("button", { name: "Revisar cancelamento" })
    );
    await user.click(
      screen.getByRole("button", { name: "Confirmar cancelamento" })
    );
    await user.click(
      await screen.findByRole("button", { name: "Descartar esta tentativa" })
    );
    const question = await screen.findByRole("alert");
    await within(question).findByRole("button", { name: "Manter tentativa" });
    await waitFor(() => expect(document.activeElement).toBe(question));
    return question;
  }

  it("Manter tentativa vem antes de Descartar tentativa, e o primeiro Tab cai nele", async () => {
    const user = userEvent.setup();
    const question = await askToDiscard(user);

    expect(names(question)).toEqual([
      "Manter tentativa",
      "Descartar tentativa",
    ]);
    await user.tab();
    expect(document.activeElement).toBe(
      within(question).getByRole("button", { name: "Manter tentativa" })
    );
  });

  it("Esc fecha a pergunta, não descarta nem fecha o diálogo, e o foco volta a Descartar esta tentativa", async () => {
    const user = userEvent.setup();
    const question = await askToDiscard(user);
    await user.tab();
    const keep = within(question).getByRole("button", {
      name: "Manter tentativa",
    });
    expect(document.activeElement).toBe(keep);

    await user.keyboard("{Escape}");

    const request = await screen.findByRole("button", {
      name: "Descartar esta tentativa",
    });
    expect(
      screen.queryByRole("button", { name: "Manter tentativa" })
    ).toBeNull();
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
    await waitFor(() => expect(document.activeElement).toBe(request));
  });
});

const setConfirming =
  (confirmingDiscard: boolean) =>
  (current: OperationSubmission): OperationSubmission =>
    current.phase === "locked" ? { ...current, confirmingDiscard } : current;

function NoticeHarness({ onEscapeAbove }: { onEscapeAbove: () => void }) {
  const [submission, setSubmission] = useState<OperationSubmission>({
    confirmingDiscard: true,
    failure: {
      discardAttempt: false,
      message: "Sem resposta.",
      reason: null,
      reloadDetail: false,
      unknownOutcome: true,
    },
    phase: "locked",
  });
  const handleKeep = useCallback(() => setSubmission(setConfirming(false)), []);
  const handleRequest = useCallback(
    () => setSubmission(setConfirming(true)),
    []
  );
  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent) => {
      if (event.key === "Escape") {
        onEscapeAbove();
      }
    },
    [onEscapeAbove]
  );
  return (
    // biome-ignore lint/a11y/noNoninteractiveElementInteractions: stands for the dialog that listens for Esc
    // biome-ignore lint/a11y/noStaticElementInteractions: see above
    <div onKeyDown={handleKeyDown}>
      <OperationFailureNotice
        onDiscardCancel={handleKeep}
        onDiscardConfirm={onDiscardConfirm}
        onDiscardRequest={handleRequest}
        submission={submission}
        warning="Pode já ter sido registrado."
      />
    </div>
  );
}

describe("o aviso da tentativa dentro de um diálogo", () => {
  it("o Esc da pergunta não chega ao diálogo, e sem a pergunta chega como antes", async () => {
    const user = userEvent.setup();
    const escapeAbove = vi.fn();
    render(<NoticeHarness onEscapeAbove={escapeAbove} />);
    const keep = screen.getByRole("button", { name: "Manter tentativa" });
    keep.focus();

    await user.keyboard("{Escape}");

    await screen.findByRole("button", { name: "Descartar esta tentativa" });
    expect(escapeAbove).not.toHaveBeenCalled();
    expect(onDiscardConfirm).not.toHaveBeenCalled();
    const request = screen.getByRole("button", {
      name: "Descartar esta tentativa",
    });
    await waitFor(() => expect(document.activeElement).toBe(request));

    await user.keyboard("{Escape}");

    expect(escapeAbove).toHaveBeenCalledTimes(1);
  });
});

function SummaryHarness({ initial }: { initial: SubmissionState }) {
  const [submission, setSubmission] = useState(initial);
  const handleKeep = useCallback(() => setSubmission(cancelDiscard), []);
  const handleRequest = useCallback(() => setSubmission(requestDiscard), []);
  return (
    <>
      <button type="button">Antes</button>
      <SummaryPanel
        errors={{}}
        evaluation={evaluation}
        offline={false}
        onDiscardCancel={handleKeep}
        onDiscardConfirm={onDiscardConfirm}
        onDiscardRequest={handleRequest}
        onKeepOnDevice={undefined}
        onRefresh={noop}
        showRequired={false}
        submission={submission}
        summary={null}
      />
    </>
  );
}

describe("Resumo da venda: a pergunta de descartar a venda", () => {
  const locked = () => failSubmission(new Error("sem resposta"), []);

  async function askToDiscard(user: ReturnType<typeof userEvent.setup>) {
    render(<SummaryHarness initial={locked()} />);
    await user.click(
      screen.getByRole("button", { name: "Descartar e começar outra venda" })
    );
    const question = await screen.findByRole("alert");
    await within(question).findByRole("button", { name: "Manter venda" });
    return question;
  }

  it("Manter venda vem antes de Descartar venda", async () => {
    const user = userEvent.setup();
    const question = await askToDiscard(user);

    expect(names(question)).toEqual(["Manter venda", "Descartar venda"]);
  });

  it("o primeiro Tab, de dentro do aviso, cai em Manter venda", async () => {
    const user = userEvent.setup();
    const question = await askToDiscard(user);
    await waitFor(() =>
      expect(question.parentElement?.contains(document.activeElement)).toBe(
        true
      )
    );

    await user.tab();

    expect(document.activeElement).toBe(
      within(question).getByRole("button", { name: "Manter venda" })
    );
  });

  it("Esc fecha a pergunta sem descartar, e o foco volta a Descartar e começar outra venda", async () => {
    const user = userEvent.setup();
    const question = await askToDiscard(user);
    await user.tab();

    await user.keyboard("{Escape}");

    const request = await screen.findByRole("button", {
      name: "Descartar e começar outra venda",
    });
    expect(onDiscardConfirm).not.toHaveBeenCalled();
    expect(question.isConnected).toBe(true);
    await waitFor(() => expect(document.activeElement).toBe(request));
  });

  it("sem a pergunta aberta, Esc não faz nada no aviso", async () => {
    const user = userEvent.setup();
    render(<SummaryHarness initial={locked()} />);
    const request = screen.getByRole("button", {
      name: "Descartar e começar outra venda",
    });
    request.focus();

    await user.keyboard("{Escape}");

    expect(document.activeElement).toBe(request);
    expect(screen.queryByRole("button", { name: "Manter venda" })).toBeNull();
  });
});

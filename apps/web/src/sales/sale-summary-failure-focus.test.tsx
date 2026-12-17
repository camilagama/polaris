// @vitest-environment happy-dom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import {
  failSubmission,
  idleSubmission,
  type SaleEvaluation,
  type SubmissionState,
} from "./sale-form-model";

const mocks = vi.hoisted(() => ({
  listBalances: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    inventory: { listBalances: mocks.listBalances },
    paymentProfile: { list: () => Promise.resolve({ profiles: [] }) },
    sale: { confirm: vi.fn() },
  },
}));

const { SummaryPanel } = await import("./sale-summary-panel");
const { SalePage } = await import("./sale-page");

const noop = () => undefined;
const FIELD = "Campo da venda";
const SESSION_NOTICE = "Aviso de sessão";
const PRODUCT_ID = "11111111-1111-4111-8111-111111111111";
const VARIANT_ID = "22222222-2222-4222-8222-222222222222";
const ORG = "0199c2d0-0000-7000-8000-00000000a001";
const ORGANIZATION = {
  id: ORG,
  name: "Loja de teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
} as never;
const NOW = new Date("2026-11-03T15:00:00.000Z");
const QUANTITY_ID = /^sale-item-.+-quantity$/;
const PICKER_NAME = /Produto ou variante/;
const PRODUCT_NAME = /Camiseta/;

const evaluation = {
  dateText: "agora",
  errors: {},
  feePreview: null,
  methodText: "Pix",
  profileText: "Sem perfil",
  summary: null,
} as unknown as SaleEvaluation;

const failed = failSubmission(
  Object.assign(new Error("sem estoque"), { code: "CONFLICT" }),
  []
);

function Panel({ submission }: { submission: SubmissionState }) {
  return (
    <>
      <button disabled={submission.phase === "failed"} type="button">
        {FIELD}
      </button>
      <input aria-label="Outro campo" />
      <div aria-label={SESSION_NOTICE} role="status" tabIndex={-1} />
      <SummaryPanel
        errors={{}}
        evaluation={evaluation}
        offline={false}
        onDiscardCancel={noop}
        onDiscardConfirm={noop}
        onDiscardRequest={noop}
        onKeepOnDevice={undefined}
        onRefresh={noop}
        showRequired={false}
        submission={submission}
        summary={null}
      />
    </>
  );
}

function noticeBox(): HTMLElement {
  const box = screen.getByRole("alert").parentElement;
  if (!box) {
    throw new Error("o aviso não tem caixa");
  }
  return box;
}

function PanelWithoutField({ submission }: { submission: SubmissionState }) {
  return (
    <>
      {submission.phase === "failed" ? null : (
        <button type="button">{FIELD}</button>
      )}
      <SummaryPanel
        errors={{}}
        evaluation={evaluation}
        offline={false}
        onDiscardCancel={noop}
        onDiscardConfirm={noop}
        onDiscardRequest={noop}
        onKeepOnDevice={undefined}
        onRefresh={noop}
        showRequired={false}
        submission={submission}
        summary={null}
      />
    </>
  );
}

function arrive(view: ReturnType<typeof render>) {
  view.rerender(<Panel submission={failed} />);
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  window.sessionStorage.clear();
  window.localStorage.clear();
});

afterEach(() => {
  vi.useRealTimers();
  cleanup();
  vi.restoreAllMocks();
});

describe("o foco quando a falha ao confirmar chega", () => {
  it("vai ao aviso quando o controle que o tinha ficou desligado", async () => {
    const view = render(<Panel submission={idleSubmission} />);
    screen.getByRole("button", { name: FIELD }).focus();
    arrive(view);
    expect(screen.getByRole("button", { name: FIELD })).toHaveProperty(
      "disabled",
      true
    );
    await waitFor(() => expect(document.activeElement).toBe(noticeBox()));
  });

  it("vai ao aviso quando o controle que o tinha saiu da página", async () => {
    const view = render(<PanelWithoutField submission={idleSubmission} />);
    const field = screen.getByRole("button", { name: FIELD });
    field.focus();
    expect(document.activeElement).toBe(field);
    view.rerender(<PanelWithoutField submission={failed} />);
    expect(field.isConnected).toBe(false);
    await waitFor(() => expect(document.activeElement).toBe(noticeBox()));
  });

  it("vai ao aviso quando o foco estava no corpo da página", async () => {
    const view = render(<Panel submission={idleSubmission} />);
    (document.activeElement as HTMLElement | null)?.blur();
    arrive(view);
    await waitFor(() => expect(document.activeElement).toBe(noticeBox()));
  });

  it("vai ao aviso quando o foco estava no botão de confirmar", async () => {
    const view = render(<Panel submission={idleSubmission} />);
    const submit =
      view.container.querySelector<HTMLButtonElement>('[type="submit"]');
    expect(submit).not.toBeNull();
    submit?.focus();
    arrive(view);
    await waitFor(() => expect(document.activeElement).toBe(noticeBox()));
  });

  it("deixa o foco num campo ligado", async () => {
    const view = render(<Panel submission={idleSubmission} />);
    const field = screen.getByRole("textbox", { name: "Outro campo" });
    field.focus();
    arrive(view);
    await screen.findByRole("alert");
    await act(async () => {
      await new Promise((resolve) => window.setTimeout(resolve, 0));
    });
    expect(document.activeElement).toBe(field);
  });

  it("deixa o foco no aviso de sessão", async () => {
    const view = render(<Panel submission={idleSubmission} />);
    const session = screen.getByLabelText(SESSION_NOTICE);
    session.focus();
    arrive(view);
    await screen.findByRole("alert");
    await act(async () => {
      await new Promise((resolve) => window.setTimeout(resolve, 0));
    });
    expect(document.activeElement).toBe(session);
  });
});

describe("escolher um produto na venda", () => {
  it("leva o foco à Quantidade", async () => {
    mocks.listBalances.mockResolvedValue({
      entries: [
        {
          isDefaultVariant: false,
          listPrice: "59.90",
          movingAverageCost: null,
          productId: PRODUCT_ID,
          productName: "Camiseta",
          productStatus: "active",
          quantity: 9,
          sku: null,
          updatedAt: null,
          values: [{ optionName: "color", optionValueName: "Azul" }],
          variantId: VARIANT_ID,
          version: 1,
        },
      ],
      more: false,
    });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(
      <StaticOrganizationProvider organization={ORGANIZATION}>
        <SalePage />
      </StaticOrganizationProvider>
    );
    await user.click(
      await screen.findByRole("combobox", { name: PICKER_NAME })
    );
    await user.click(await screen.findByRole("option", { name: PRODUCT_NAME }));
    await waitFor(() =>
      expect(document.activeElement?.id ?? "").toMatch(QUANTITY_ID)
    );
  });
});

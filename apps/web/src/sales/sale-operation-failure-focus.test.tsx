// @vitest-environment happy-dom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const cancelSale = vi.fn();
const returnSale = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    sale: {
      cancel: (input: unknown) => cancelSale(input),
      return: (input: unknown) => returnSale(input),
    },
  },
}));

const { SaleCancelPanel } = await import("./sale-cancel-panel");
const { SaleReturnPanel } = await import("./sale-return-panel");

type User = ReturnType<typeof userEvent.setup>;

const SALE_ID = "00000000-0000-4000-8000-000000000071";
const RETRY_BUTTON = { name: "Tentar novamente" };
const DISCARD_REQUEST = { name: "Descartar esta tentativa" };
const DISCARD_CONFIRM = { name: "Descartar tentativa" };
const KEEP_ATTEMPT = { name: "Manter tentativa" };
const HELP_BUTTON = { name: "Sobre Cancelar venda" };
const NETWORK_TEXT = /Não foi possível confirmar/;
const REFUSAL_TEXT = /O Polaris recusou o pedido/;
const REASON_FIELD = /Motivo/;
const AMOUNT_FIELD = /Devolver agora/;
const QUESTION_TEXT = /Descartar esta tentativa não desfaz/;

const onClose = vi.fn();
const onSaleChanged = vi.fn();

const CANCEL_PROPS = {
  finalFocus: undefined,
  onClose,
  onSaleChanged,
  organizationId: "loja-a",
  saleId: SALE_ID,
  saleItemCount: 2,
};

interface Scenario {
  confirm: { name: string };
  mock: typeof cancelSale;
  panel: () => ReactElement;
  prepare: (user: User) => Promise<void>;
}

const SCENARIOS: Record<string, Scenario> = {
  "Cancelar venda": {
    confirm: { name: "Confirmar cancelamento" },
    mock: cancelSale,
    panel: () => <SaleCancelPanel {...CANCEL_PROPS} open />,
    async prepare(user) {
      await user.click(
        await screen.findByRole("combobox", { name: REASON_FIELD })
      );
      await user.click(
        await screen.findByRole("option", { name: "Erro de lançamento" })
      );
      await user.click(
        screen.getByRole("button", { name: "Revisar cancelamento" })
      );
    },
  },
  "Registrar devolução": {
    confirm: { name: "Confirmar devolução" },
    mock: returnSale,
    panel: () => (
      <SaleReturnPanel
        finalFocus={undefined}
        onClose={onClose}
        onSaleChanged={onSaleChanged}
        open
        organizationId="loja-a"
        paymentParts={1}
        rows={[
          {
            available: 5,
            label: "Camiseta",
            position: 0,
            restocked: 0,
            returned: 0,
            sold: 5,
          },
        ]}
        saleId={SALE_ID}
      />
    ),
    async prepare(user) {
      await user.type(
        await screen.findByRole("textbox", { name: AMOUNT_FIELD }),
        "1"
      );
      await user.click(
        screen.getByRole("button", { name: "Revisar devolução" })
      );
    },
  },
};

const refusal = () =>
  Object.assign(new Error("recusado"), { code: "BAD_REQUEST" });

function deferred() {
  let reject: (error: unknown) => void = () => undefined;
  const promise = new Promise<never>((_, fail) => {
    reject = fail;
  });
  return { promise, reject };
}

/**
 * The browser drops the focus of a control that goes `disabled`; happy-dom keeps it, and its `blur()` does nothing on a
 * control that is already off. The command is the last moment before React turns the button off, so the focus is
 * released there, as the browser would.
 */
function holdCommand(
  mock: typeof cancelSale,
  pending: ReturnType<typeof deferred>
) {
  mock.mockImplementationOnce(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    return pending.promise;
  });
}

async function startSending(
  scenario: Scenario,
  user: User,
  failure: ReturnType<typeof deferred>
) {
  holdCommand(scenario.mock, failure);
  const view = render(scenario.panel());
  await scenario.prepare(user);
  const confirm = screen.getByRole("button", scenario.confirm);
  await user.click(confirm);
  await waitFor(() => expect(confirm.hasAttribute("disabled")).toBe(true));
  return view;
}

async function settle(
  failure: ReturnType<typeof deferred>,
  error: unknown,
  text: RegExp
) {
  failure.reject(error);
  const dialog = await screen.findByRole("dialog");
  await waitFor(() => expect(dialog.textContent).toMatch(text));
}

function alertOf(text: RegExp) {
  const alert = screen
    .getAllByRole("alert")
    .find((candidate) => text.test(candidate.textContent ?? ""));
  if (!alert) {
    throw new Error("alert not found");
  }
  return alert;
}

beforeEach(() => {
  cancelSale.mockReset();
  returnSale.mockReset();
  onClose.mockReset();
  onSaleChanged.mockReset();
});

afterEach(cleanup);

describe.each(Object.entries(SCENARIOS))(
  "%s: a falha e o descarte",
  (_name, scenario) => {
    it("a recusa definitiva leva o foco ao aviso com a mensagem", async () => {
      const user = userEvent.setup();
      const failure = deferred();
      await startSending(scenario, user, failure);

      await settle(failure, refusal(), REFUSAL_TEXT);

      await waitFor(() =>
        expect(document.activeElement).toBe(alertOf(REFUSAL_TEXT))
      );
    });

    it("o resultado incerto leva o foco ao aviso, e Tentar novamente que falha de novo também", async () => {
      const user = userEvent.setup();
      const failure = deferred();
      await startSending(scenario, user, failure);
      await settle(failure, new TypeError("network"), NETWORK_TEXT);
      await waitFor(() =>
        expect(document.activeElement).toBe(alertOf(NETWORK_TEXT))
      );

      const again = deferred();
      holdCommand(scenario.mock, again);
      const retry = screen.getByRole("button", RETRY_BUTTON);
      await user.click(retry);
      await waitFor(() => expect(retry.hasAttribute("disabled")).toBe(true));
      expect(document.activeElement).toBe(document.body);

      again.reject(new TypeError("network"));
      await waitFor(() =>
        expect(document.activeElement).toBe(alertOf(NETWORK_TEXT))
      );
    });

    it("Descartar esta tentativa leva o foco ao aviso, nunca ao botão destrutivo, e Manter tentativa o devolve", async () => {
      const user = userEvent.setup();
      const failure = deferred();
      await startSending(scenario, user, failure);
      await settle(failure, new TypeError("network"), NETWORK_TEXT);

      await user.click(screen.getByRole("button", DISCARD_REQUEST));
      await waitFor(() =>
        expect(document.activeElement).toBe(alertOf(QUESTION_TEXT))
      );
      expect(document.activeElement).not.toBe(
        screen.getByRole("button", DISCARD_CONFIRM)
      );
      expect(onClose).not.toHaveBeenCalled();

      await user.click(screen.getByRole("button", KEEP_ATTEMPT));
      await waitFor(() =>
        expect(document.activeElement).toBe(
          screen.getByRole("button", DISCARD_REQUEST)
        )
      );
    });
  }
);

describe("quem foi a outro controle do diálogo durante o envio", () => {
  const scenario = SCENARIOS["Cancelar venda"] as Scenario;

  it.each([
    ["a recusa definitiva", refusal(), REFUSAL_TEXT],
    ["o resultado incerto", new TypeError("network"), NETWORK_TEXT],
  ])("fica nele em %s", async (_name, error, text) => {
    const user = userEvent.setup();
    const failure = deferred();
    await startSending(scenario, user, failure);
    const help = screen.getByRole("button", HELP_BUTTON);
    help.focus();
    expect(document.activeElement).toBe(help);

    await settle(failure, error, text);
    await waitFor(() => expect(alertOf(text)).toBeTruthy());
    await new Promise<void>((resolve) => {
      window.setTimeout(resolve, 0);
    });

    expect(document.activeElement).toBe(help);
  });
});

describe("Registrar devolução: quem foi a outro controle durante o envio", () => {
  const scenario = SCENARIOS["Registrar devolução"] as Scenario;

  afterEach(() => {
    vi.useRealTimers();
  });

  it("o resultado incerto não tira o foco do aviso de revisão em que a pessoa clicou (a devolução não tem outro controle durante o envio)", async () => {
    const user = userEvent.setup();
    const failure = deferred();
    await startSending(scenario, user, failure);
    const review = screen
      .getByText("Confirme a devolução")
      .closest<HTMLElement>("[tabindex]");
    if (!review) {
      throw new Error("review notice not found");
    }
    review.focus();
    expect(document.activeElement).toBe(review);

    vi.useFakeTimers({ toFake: ["setTimeout"] });
    await act(async () => failure.reject(new TypeError("network")));
    await act(async () => vi.runAllTimersAsync());

    expect(alertOf(NETWORK_TEXT)).toBeTruthy();
    expect(document.activeElement).toBe(review);
  });
});

describe("o diálogo aberto de novo sobre a mesma falha", () => {
  it("mantém o foco inicial no motivo, sem ir ao aviso que já foi lido", async () => {
    const user = userEvent.setup();
    const scenario = SCENARIOS["Cancelar venda"] as Scenario;
    const failure = deferred();
    const view = await startSending(scenario, user, failure);
    await settle(failure, refusal(), REFUSAL_TEXT);
    await waitFor(() =>
      expect(document.activeElement).toBe(alertOf(REFUSAL_TEXT))
    );

    view.rerender(<SaleCancelPanel {...CANCEL_PROPS} open={false} />);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    view.rerender(<SaleCancelPanel {...CANCEL_PROPS} open />);

    const reason = await screen.findByRole("combobox", { name: REASON_FIELD });
    await waitFor(() => expect(document.activeElement).toBe(reason));
    await new Promise<void>((resolve) => {
      window.setTimeout(resolve, 0);
    });
    expect(document.activeElement).toBe(reason);
  });
});

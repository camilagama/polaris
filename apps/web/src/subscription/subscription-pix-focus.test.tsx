// @vitest-environment happy-dom
import type { BillingPlanView } from "@polaris/contracts";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { planRead } from "../lib/plan-read";
import { REREAD_EVERY_MS } from "./subscription-model";
import { SubscriptionPage } from "./subscription-page";

const readPlan = vi.fn();
const startCheckout = vi.fn();
const workerAnswers = vi.fn();

vi.mock("../app-shell/signed-in-email", () => ({
  useSignedInUser: () => ({ email: null, name: null }),
}));
vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  workerAnswers: () => workerAnswers(),
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    billing: {
      readPlan: (input: unknown, options: unknown) => readPlan(input, options),
      startCheckout: (input: unknown) => startCheckout(input),
    },
  },
}));

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};

const FREE = {
  accessEndsAt: null,
  cycleMonths: null,
  kept: { historyMonths: 3, products: 18, sales: 47 },
  limits: { goals: 1, images: 30, variants: 50 },
  method: null,
  nextCharge: null,
  offer: {
    methods: ["card", "pix_automatic"],
    prices: [
      { amount: "24.90", cycleMonths: 1 },
      { amount: "249.00", cycleMonths: 12 },
    ],
  },
  recovery: null,
  refund: null,
  refundPending: false,
  refundWindowEndedOn: null,
  renewalCancelled: false,
  resubscribeFrom: null,
  state: "free",
  trialAvailable: true,
  usage: { goals: 1, images: 12, variants: 10 },
} as BillingPlanView;
const WAITING = { ...FREE, state: "trial_setup" } as BillingPlanView;
const GRANTED = {
  ...FREE,
  cycleMonths: 1,
  method: "pix_automatic",
  nextCharge: { amount: "24.90", cycleMonths: 1, on: "2026-12-23" },
  state: "trialing",
  trialAvailable: false,
} as BillingPlanView;

const SUBMIT = { name: /Começar|Assinar/ };
const EMV = "00020126580014br.gov.bcb.pix";
const CHOOSE_AGAIN = { name: "Escolher outra forma de pagamento" };
const PAGE_TITLE = { level: 1, name: "Assinatura" };
const PIX_TITLE = { name: "Pix Automático" };
const OFFER_TITLE = { name: "Plano Pro" };

const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

const START = new Date("2026-12-15T15:00:00.000Z").getTime();
let started = 0;

beforeEach(() => {
  started += 1;
  vi.useFakeTimers({
    now: new Date(START + started * 60_000),
    toFake: [
      "Date",
      "setTimeout",
      "clearTimeout",
      "setInterval",
      "clearInterval",
    ],
  });
  readPlan.mockReset();
  startCheckout.mockReset();
  workerAnswers.mockReset();
  workerAnswers.mockResolvedValue(true);
  planRead.clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

async function open(plan: BillingPlanView) {
  readPlan.mockResolvedValue(plan);
  render(
    <StaticOrganizationProvider billingSelfService organization={ORGANIZATION}>
      <SubscriptionPage />
    </StaticOrganizationProvider>
  );
  await advance(0);
}

/**
 * The browser drops the focus of a control that turns `disabled` while the call runs. happy-dom keeps it and ignores
 * `blur()` on a disabled control, so the test lets go of the button on the form's submit, before React disables it.
 */
async function makePixCode() {
  const submit = screen.getByRole("button", SUBMIT);
  fireEvent.click(screen.getAllByRole("radio")[3] as HTMLElement);
  await advance(0);
  fireEvent.change(screen.getByLabelText("Nome"), {
    target: { value: "Maria da Silva" },
  });
  fireEvent.change(screen.getByLabelText("CPF ou CNPJ"), {
    target: { value: "529.982.247-25" },
  });
  fireEvent.change(screen.getByLabelText("E-mail"), {
    target: { value: "maria@loja.test" },
  });
  let succeed: (value: unknown) => void = () => undefined;
  startCheckout.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        succeed = resolve;
      })
  );
  submit.focus();
  submit.closest("form")?.addEventListener("submit", () => submit.blur(), {
    once: true,
  });
  fireEvent.click(submit);
  await advance(0);
  expect(document.activeElement).toBe(document.body);
  succeed({ handoff: { emv: EMV, kind: "pix", url: null } });
  await advance(0);
}

/** A control that leaves the page takes its focus with it in the browser; happy-dom keeps it, so the test lets go. */
function leaveWith(control: HTMLElement, leave: () => void) {
  control.focus();
  expect(document.activeElement).toBe(control);
  leave();
  if (document.activeElement === control) {
    control.blur();
  }
}

async function chooseAgain() {
  const button = screen.getByRole("button", CHOOSE_AGAIN);
  leaveWith(button, () => fireEvent.click(button));
  await advance(0);
}

async function grantPlan() {
  readPlan.mockResolvedValue(GRANTED);
  await advance(REREAD_EVERY_MS);
  expect(screen.queryByRole("heading", PIX_TITLE)).toBeNull();
}

describe("o foco nas trocas da Assinatura que tiram o controle focado", () => {
  it("vai ao título Pix Automático depois de gerar o código", async () => {
    await open(FREE);
    await makePixCode();

    expect(screen.getByDisplayValue(EMV)).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("heading", PIX_TITLE));
    expect(startCheckout).toHaveBeenCalledTimes(1);
  });

  it("vai ao título Plano Pro ao escolher outra forma, a partir do Pix", async () => {
    await open(FREE);
    await makePixCode();

    await chooseAgain();

    expect(screen.queryByRole("heading", PIX_TITLE)).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByRole("heading", OFFER_TITLE)
    );
  });

  it("vai ao título Plano Pro ao escolher outra forma, na espera da forma de pagamento", async () => {
    await open(WAITING);

    await chooseAgain();

    expect(document.activeElement).toBe(
      screen.getByRole("heading", OFFER_TITLE)
    );
  });

  it("o título que recebe o foco não fica como parada do Tab", async () => {
    await open(FREE);
    await makePixCode();
    const title = screen.getByRole("heading", PIX_TITLE);
    expect(title.getAttribute("tabindex")).toBe("-1");

    const field = screen.getByDisplayValue(EMV);
    field.focus();
    fireEvent.blur(title);

    expect(title.hasAttribute("tabindex")).toBe(false);
  });

  it("não move o foco de quem já foi a outro controle antes de escolher outra forma", async () => {
    await open(FREE);
    await makePixCode();
    const other = document.createElement("button");
    other.textContent = "Outro controle";
    document.body.append(other);
    other.focus();
    const button = screen.getByRole("button", CHOOSE_AGAIN);

    fireEvent.click(button);
    await advance(0);

    expect(document.activeElement).toBe(other);
    other.remove();
  });

  it("leva o foco a Assinatura quando a releitura concede o plano com o foco no Copiar", async () => {
    await open(FREE);
    await makePixCode();
    const copy = screen.getByRole("button", { name: "Copiar" });
    copy.focus();
    fireEvent.focus(copy);
    expect(document.activeElement).toBe(copy);
    readPlan.mockResolvedValue(GRANTED);

    await advance(REREAD_EVERY_MS);
    if (document.activeElement === copy) {
      copy.blur();
    }

    expect(screen.queryByRole("heading", PIX_TITLE)).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByRole("heading", PAGE_TITLE)
    );
  });

  it("leva o foco a Assinatura quando a releitura concede o plano com o foco em Escolher outra forma", async () => {
    await open(WAITING);
    const button = screen.getByRole("button", CHOOSE_AGAIN);
    button.focus();
    fireEvent.focus(button);
    readPlan.mockResolvedValue(GRANTED);

    await advance(REREAD_EVERY_MS);
    if (document.activeElement === button) {
      button.blur();
    }

    expect(screen.queryByRole("button", CHOOSE_AGAIN)).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByRole("heading", PAGE_TITLE)
    );
  });

  it("não move o foco de quem está em outro controle quando o plano é concedido", async () => {
    await open(FREE);
    await makePixCode();
    const other = document.createElement("button");
    other.textContent = "Outro controle";
    document.body.append(other);
    other.focus();
    fireEvent.focus(other);

    await grantPlan();

    expect(document.activeElement).toBe(other);
    other.remove();
  });

  it("não move o foco de quem já estava no corpo quando o plano é concedido", async () => {
    await open(FREE);
    await makePixCode();
    const title = screen.getByRole("heading", PIX_TITLE);
    title.blur();
    expect(document.activeElement).toBe(document.body);

    await grantPlan();

    expect(document.activeElement).toBe(document.body);
  });
});

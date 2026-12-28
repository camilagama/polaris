// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DashboardPage } from "./dashboard-page";

/**
 * "Atualizar" of the Resultado that fails with the server's figures of the period still on screen: the notice says
 * the update failed, in the tone of attention. Without figures, and for a refusal of the server, the notice keeps its
 * own sentence and the tone of error. The hook is the real one: only the server is faked.
 */

const mocks = vi.hoisted(() => ({
  periodSummary: vi.fn(),
}));

vi.mock("../lib/current-organization", () => ({
  useCurrentOrganization: () => ({
    organization: { role: "owner", timezone: "America/Sao_Paulo" },
    organizationId: "org-a",
  }),
}));
vi.mock("../lib/browser-connection", () => ({
  browserConnection: { isOnline: () => true, mayRetryRead: () => false },
  useConnectionOnline: () => true,
}));
vi.mock("../offline/runtime/runtime-context", () => ({
  useRuntimeSnapshot: () => null,
}));
vi.mock("./use-goals", () => ({
  useGoals: () => ({
    reload: () => undefined,
    state: { error: null, goals: [], isLoading: false },
  }),
}));
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    report: {
      dailySales: () => Promise.reject(new Error("sem comparação")),
      periodSummary: (input: unknown) => mocks.periodSummary(input),
    },
  },
}));

const NOW = new Date("2026-10-25T15:00:00.000Z");
const UPDATE_FAILED =
  "Não foi possível atualizar. O que está na tela pode estar desatualizado.";
const ONLY_ONLINE = "Este período só abre com conexão.";
const GENERIC = "Não foi possível carregar o resultado.";
const UNAVAILABLE = "O resultado está temporariamente indisponível.";
const NO_ACCESS = "Sua conta não tem acesso ao resultado desta loja.";
const BAD_PERIOD =
  "Não foi possível calcular o resultado deste período. Escolha outro período.";
const NOT_ACCEPTED =
  "Não foi possível carregar o resultado: falta aceitar os Termos de Uso e a Política de Privacidade.";
const REFRESH = "Atualizar";
const RETRY = "Tentar novamente";
const UPDATED_AT = /Atualizado às/;

interface Asked {
  from: string;
  to: string;
}

function summaryOf({ from, to }: Asked) {
  return {
    cards: {
      items: 25,
      marginPercent: "41.20",
      netSales: "1250.00",
      operatingResult: "1000.00",
      salesCount: 25,
      ticket: "50.00",
    },
    chain: {
      anticipationFees: "0.00",
      cogs: "250.00",
      commercialSurcharges: "0.00",
      contributionMargin: "1000.00",
      discounts: "0.00",
      estimatedOperatingResult: "1000.00",
      grossProfit: "1000.00",
      grossSales: "1250.00",
      linkedExpenses: "0.00",
      netSales: "1250.00",
      operatingExpenses: "0.00",
      processingFees: "0.00",
      returns: "0.00",
    },
    generatedAt: NOW.toISOString(),
    period: { from, to },
    quality: {
      anticipationFeesUnknown: 0,
      itemLines: 25,
      itemLinesWithUnknownCost: 0,
      level: "complete",
      linkedExpenses: 0,
      missing: [],
      operatingExpenses: 0,
      processingFeesUnknown: 0,
      salesCount: 25,
    },
  };
}

const serve = () =>
  mocks.periodSummary.mockImplementation((asked: Asked) =>
    Promise.resolve(summaryOf(asked))
  );

const rpcError = (code: string, data?: unknown) =>
  Object.assign(new Error(code), { code, data });
const noAnswer = () =>
  Object.assign(new Error("sem resposta"), { name: "NoWorkerAnswerError" });
const timedOut = () =>
  Object.assign(new Error("tempo"), { name: "TimeoutError" });

const rejects = (error: unknown) => () => Promise.reject(error);

const said = () => document.body.textContent ?? "";
const retry = () => screen.queryByRole("button", { name: RETRY });
const notice = () => retry()?.closest('[data-slot="alert"]') ?? null;
/** The net sales the server answered, on the card and the chain: the skeleton has no figure. */
const figures = () => said().includes("1.250,00");
const updatedAt = () =>
  UPDATED_AT.test(document.querySelector("header")?.textContent ?? "");
const refreshButton = () => screen.getByRole("button", { name: REFRESH });
/** What the `aria-live` region of the Resultado says to the screen reader. */
const announced = () =>
  document.getElementById("dashboard-updated")?.textContent ?? "";

function expectAttentionTone() {
  expect(notice()?.getAttribute("role")).toBe("status");
  expect(notice()?.querySelector(".lucide-triangle-alert")).not.toBeNull();
}

function expectErrorTone() {
  expect(notice()?.getAttribute("role")).toBe("alert");
  expect(notice()?.querySelector(".lucide-circle-alert")).not.toBeNull();
}

async function openYear() {
  window.history.replaceState(null, "", "/?screen=dashboard&periodo=este-ano");
  render(<DashboardPage />);
  await waitFor(() => expect(figures()).toBe(true));
}

async function refresh() {
  const before = mocks.periodSummary.mock.calls.length;
  act(() => {
    fireEvent.click(refreshButton());
  });
  expect(mocks.periodSummary.mock.calls.length).toBeGreaterThan(before);
  await waitFor(() =>
    expect(refreshButton().getAttribute("aria-busy")).toBeNull()
  );
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  window.localStorage.clear();
  serve();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Resultado: Atualizar que falha com os números na tela", () => {
  it.each([
    ["sem resposta", rejects(noAnswer())],
    ["com o tempo esgotado", rejects(timedOut())],
    ["com o código TIMEOUT", rejects(rpcError("TIMEOUT"))],
    ["com erro 500", rejects(rpcError("INTERNAL_SERVER_ERROR"))],
    ["com o serviço indisponível", rejects(rpcError("SERVICE_UNAVAILABLE"))],
    ["com um código sem motivo próprio", rejects(rpcError("NOT_FOUND"))],
    ["com resposta ilegível", () => Promise.resolve("<html></html>")],
  ])("%s diz que não atualizou e mantém os números", async (_name, answer) => {
    await openYear();
    expect(updatedAt()).toBe(true);
    mocks.periodSummary.mockImplementation(answer);

    await refresh();

    expect(screen.getByText(UPDATE_FAILED)).toBeTruthy();
    expectAttentionTone();
    expect(figures()).toBe(true);
    expect(updatedAt()).toBe(true);
    for (const old of [ONLY_ONLINE, GENERIC, UNAVAILABLE]) {
      expect(said()).not.toContain(old);
    }
  });

  it("a leitura seguinte que dá certo tira o aviso", async () => {
    await openYear();
    mocks.periodSummary.mockImplementation(rejects(noAnswer()));
    await refresh();
    serve();

    act(() => {
      fireEvent.click(retry() as HTMLElement);
    });
    // the notice leaves as soon as the read starts: only the end of the read proves it does not come back
    await waitFor(() =>
      expect(refreshButton().getAttribute("aria-busy")).toBeNull()
    );

    expect(said()).not.toContain(UPDATE_FAILED);
    expect(retry()).toBeNull();
    expect(figures()).toBe(true);
  });

  it("um período sem vendas, lido do servidor, também diz que não atualizou", async () => {
    mocks.periodSummary.mockImplementation((asked: Asked) => {
      const summary = summaryOf(asked);
      return Promise.resolve({
        ...summary,
        quality: { ...summary.quality, level: "no_data" },
      });
    });
    window.history.replaceState(
      null,
      "",
      "/?screen=dashboard&periodo=este-ano"
    );
    render(<DashboardPage />);
    await waitFor(() => expect(said()).toContain("Sem vendas nem despesas"));
    mocks.periodSummary.mockImplementation(rejects(noAnswer()));

    await refresh();

    expect(screen.getByText(UPDATE_FAILED)).toBeTruthy();
    expect(said()).toContain("Sem vendas nem despesas");
    expect(said()).not.toContain(ONLY_ONLINE);
  });

  it.each([
    ["FORBIDDEN", rpcError("FORBIDDEN"), NO_ACCESS],
    ["UNAUTHORIZED", rpcError("UNAUTHORIZED"), GENERIC],
    [
      "o aceite pendente",
      rpcError("FORBIDDEN", { reason: "legal_acceptance_required" }),
      NOT_ACCEPTED,
    ],
    ["BAD_REQUEST", rpcError("BAD_REQUEST"), BAD_PERIOD],
  ])("%s mantém a frase e o tom de erro", async (_name, error, sentence) => {
    await openYear();
    mocks.periodSummary.mockImplementation(rejects(error));

    await refresh();

    expect(screen.getByText(sentence)).toBeTruthy();
    expectErrorTone();
    expect(said()).not.toContain(UPDATE_FAILED);
  });
});

describe("Resultado: o que o leitor de tela ouve depois de Atualizar", () => {
  it.each([
    ["sem resposta", noAnswer()],
    ["com erro 500", rpcError("INTERNAL_SERVER_ERROR")],
    ["com a recusa FORBIDDEN", rpcError("FORBIDDEN")],
  ])(
    "a falha %s não é dita como Atualizado, e o horário do título fica",
    async (_name, error) => {
      await openYear();
      expect(announced()).toBe("Atualizado às 12:00");
      mocks.periodSummary.mockImplementation(rejects(error));

      await refresh();

      expect(figures()).toBe(true);
      expect(retry()).not.toBeNull();
      expect(announced()).toBe("");
      expect(document.querySelector("header")?.textContent).toContain(
        "Atualizado às 12:00"
      );
    }
  );

  it("a leitura seguinte que dá certo diz o horário novo", async () => {
    await openYear();
    mocks.periodSummary.mockImplementation(rejects(noAnswer()));
    await refresh();
    expect(announced()).toBe("");
    mocks.periodSummary.mockImplementation((asked: Asked) =>
      Promise.resolve({
        ...summaryOf(asked),
        generatedAt: "2026-10-25T15:05:00.000Z",
      })
    );

    await refresh();

    expect(announced()).toBe("Atualizado às 12:05");
  });
});

describe("Resultado: leitura que falha sem números na tela", () => {
  it.each([
    ["sem resposta", rejects(noAnswer()), ONLY_ONLINE],
    ["com erro 500", rejects(rpcError("INTERNAL_SERVER_ERROR")), GENERIC],
    [
      "com o serviço indisponível",
      rejects(rpcError("SERVICE_UNAVAILABLE")),
      UNAVAILABLE,
    ],
    ["com resposta ilegível", () => Promise.resolve("<html></html>"), GENERIC],
  ])(
    "na primeira carga %s as frases continuam",
    async (_name, answer, sentence) => {
      mocks.periodSummary.mockImplementation(answer);
      window.history.replaceState(
        null,
        "",
        "/?screen=dashboard&periodo=este-ano"
      );
      render(<DashboardPage />);

      await waitFor(() => expect(retry()).not.toBeNull());

      expect(notice()?.textContent).toContain(sentence);
      expectErrorTone();
      expect(said()).not.toContain(UPDATE_FAILED);
    }
  );

  it("na troca de período a frase é a de tela sem números", async () => {
    await openYear();
    mocks.periodSummary.mockImplementation(rejects(noAnswer()));

    act(() => {
      window.history.replaceState(
        null,
        "",
        "/?screen=dashboard&periodo=30-dias"
      );
      window.dispatchEvent(new PopStateEvent("popstate"));
    });

    await waitFor(() => expect(retry()).not.toBeNull());
    expect(notice()?.textContent).toContain(ONLY_ONLINE);
    expectErrorTone();
    expect(figures()).toBe(false);
    expect(said()).not.toContain(UPDATE_FAILED);
  });
});

// @vitest-environment happy-dom
import { ORPCError } from "@orpc/client";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const list = vi.fn();
const listCategories = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    expense: {
      list: (input: unknown) => list(input),
      listCategories: (input: unknown) => listCategories(input),
    },
  },
}));

import { browserConnection } from "../lib/browser-connection";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { ACCESS_DENIED_TEXT } from "../lib/rpc-error";
import { ExpensesPage } from "./expenses-page";

// the notice drops "Tente novamente." from the sentence: its button already asks
const EXPENSES = "Não foi possível carregar as despesas.";
const CATEGORIES = "Não foi possível carregar as categorias.";
const EXPENSES_NO_ANSWER =
  "Não foi possível carregar as despesas: a conexão falhou.";
const CATEGORIES_NO_ANSWER =
  "Não foi possível carregar as categorias: a conexão falhou.";
const MISSING = "falta aceitar os Termos de Uso e a Política de Privacidade.";

const emptyMonth = {
  count: 0,
  expenses: [],
  nextCursor: null,
  total: "0.00",
  totalsByCategory: [],
};

const noAnswer = () => new TypeError("Failed to fetch");
const noLegalAcceptance = () =>
  new ORPCError("FORBIDDEN", {
    data: { reason: "legal_acceptance_required" },
    status: 403,
  });

function renderPage() {
  return render(
    <StaticOrganizationProvider
      organization={{
        id: "org_1",
        name: "Loja do teste",
        role: "owner",
        timezone: "America/Sao_Paulo",
      }}
    >
      <ExpensesPage />
    </StaticOrganizationProvider>
  );
}

const alertTexts = () =>
  screen
    .queryAllByRole("alert")
    .map((alert) => alert.textContent?.replace("Tentar novamente", "") ?? "");

beforeEach(() => {
  list.mockReset().mockResolvedValue(emptyMonth);
  listCategories.mockReset().mockResolvedValue({ categories: [] });
  vi.spyOn(browserConnection, "mayRetryRead").mockReturnValue(false);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Despesas: a read that failed names what did not load", () => {
  it.each([
    ["no answer", noAnswer, CATEGORIES_NO_ANSWER],
    ["a failure with no reason", () => new Error("boom"), CATEGORIES],
    ["no session", () => new ORPCError("UNAUTHORIZED"), CATEGORIES],
    [
      "a 500",
      () => new ORPCError("INTERNAL_SERVER_ERROR", { status: 500 }),
      CATEGORIES,
    ],
    [
      "no legal acceptance",
      noLegalAcceptance,
      `Não foi possível carregar as categorias: ${MISSING}`,
    ],
  ])("only the categories, %s", async (_case, failure, sentence) => {
    listCategories.mockRejectedValue(failure());

    renderPage();

    await screen.findByRole("alert");
    expect(alertTexts()).toEqual([sentence]);
  });

  it.each([
    ["no answer", noAnswer, CATEGORIES_NO_ANSWER, EXPENSES_NO_ANSWER],
    ["no session", () => new ORPCError("UNAUTHORIZED"), CATEGORIES, EXPENSES],
    [
      "no legal acceptance",
      noLegalAcceptance,
      `Não foi possível carregar as categorias: ${MISSING}`,
      `Não foi possível carregar as despesas: ${MISSING}`,
    ],
    [
      "a 503 with a reason",
      () =>
        new ORPCError("SERVICE_UNAVAILABLE", {
          data: { reason: "server_busy" },
          status: 503,
        }),
      "As categorias estão temporariamente indisponíveis.",
      "As despesas estão temporariamente indisponíveis.",
    ],
  ])(
    "both reads, %s: only the sentence of the month's list",
    async (_case, failure, categories, expenses) => {
      list.mockRejectedValue(failure());
      listCategories.mockRejectedValue(failure());

      renderPage();

      await screen.findByText(expenses);
      expect(alertTexts()).toEqual([expenses]);
      expect(screen.queryByText(categories)).toBeNull();
    }
  );

  it.each([
    ["no permission", "FORBIDDEN", ACCESS_DENIED_TEXT],
    [
      "service out",
      "SERVICE_UNAVAILABLE",
      "As categorias estão temporariamente indisponíveis.",
    ],
  ])(
    "keeps the sentence of a specific reason: %s",
    async (_case, code, text) => {
      listCategories.mockRejectedValue(new ORPCError(code));

      renderPage();

      await screen.findByRole("alert");
      expect(alertTexts()).toEqual([text]);
    }
  );
});

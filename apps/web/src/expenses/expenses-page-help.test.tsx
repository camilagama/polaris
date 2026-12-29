// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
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

vi.mock("../lib/motion-level", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/motion-level")>()),
  useMotionLevel: () => "none" as const,
}));

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionOnline: () => true,
}));

import { StaticOrganizationProvider } from "../lib/current-organization";
import { helpTipTextProblem } from "../ui/help-tip-text";
import { ExpensesPage } from "./expenses-page";

const NOW = new Date("2026-11-15T15:00:00.000Z");
const HELP =
  "Cada despesa conta no mês a que se refere, não no dia do pagamento. A despesa recorrente lança aluguel, assinaturas e outros custos fixos sozinha.";

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  window.history.replaceState(null, "", "/expenses");
  list.mockResolvedValue({
    count: 0,
    expenses: [],
    nextCursor: null,
    total: "0.00",
    totalsByCategory: [],
  });
  listCategories.mockResolvedValue({ categories: [] });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("o (i) de Despesas", () => {
  it("explica a competência e a despesa recorrente, dentro do limite de 160 caracteres", async () => {
    const user = userEvent.setup();
    render(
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
    expect(screen.queryByText(HELP)).toBeNull();
    await user.click(screen.getByRole("button", { name: "Sobre Despesas" }));
    expect(await screen.findByText(HELP)).toBeTruthy();
    expect(helpTipTextProblem(HELP)).toBeNull();
  });
});

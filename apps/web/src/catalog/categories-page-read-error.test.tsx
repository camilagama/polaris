// @vitest-environment happy-dom
import { ORPCError } from "@orpc/client";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const list = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    category: {
      list: (input: unknown) => list(input),
    },
  },
}));

import { browserConnection } from "../lib/browser-connection";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { CategoriesPage } from "./categories-page";

// the notice drops "Tente novamente." from the sentence: its button already asks
const CATEGORIES = "Não foi possível carregar as categorias.";
const WRITE_WORDS = /alteração|salva/i;

beforeEach(() => {
  list.mockReset();
  vi.spyOn(browserConnection, "mayRetryRead").mockReturnValue(false);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Categorias: a read that failed never talks about a change", () => {
  it.each([
    ["no answer", () => new TypeError("Failed to fetch")],
    ["a 500", () => new ORPCError("INTERNAL_SERVER_ERROR", { status: 500 })],
    ["a 400", () => new ORPCError("BAD_REQUEST", { status: 400 })],
    ["a failure with no reason", () => new Error("boom")],
  ])("%s says the categories did not load", async (_case, failure) => {
    list.mockRejectedValue(failure());

    render(
      <StaticOrganizationProvider
        organization={{
          id: "org_1",
          name: "Loja do teste",
          role: "owner",
          timezone: "America/Sao_Paulo",
        }}
      >
        <CategoriesPage />
      </StaticOrganizationProvider>
    );

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(CATEGORIES);
    expect(alert.textContent).not.toMatch(WRITE_WORDS);
  });
});

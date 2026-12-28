// @vitest-environment happy-dom
import { CLOSURE_PHASES } from "@polaris/domain/organization/closure-deadlines";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readClosedStores } from "../organization/closed-stores-memory";
import { FirstAccess } from "./first-access";

const listClosed = vi.hoisted(() => vi.fn());

vi.mock("../lib/orpc", () => ({
  orpcClient: { organization: { listClosed: () => listClosed() } },
}));

const replace = vi.fn<(url: string | URL) => void>();

beforeEach(() => {
  window.localStorage.clear();
  window.history.replaceState({}, "", "/");
  listClosed.mockReset();
  replace.mockReset();
  vi.spyOn(window.location, "replace").mockImplementation(replace);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("FirstAccess: a loja encerrada em qualquer fase ainda não apagada", () => {
  it.each(CLOSURE_PHASES.filter((phase) => phase !== "purged"))(
    "na fase %s leva ao painel dela e fica lembrada, sem oferecer o formulário",
    async (phase) => {
      listClosed.mockResolvedValue({
        organizations: [{ id: "org-a", name: "Loja Azul", phase }],
      });

      render(
        <FirstAccess>
          <p>formulário</p>
        </FirstAccess>
      );

      await waitFor(() =>
        expect(replace).toHaveBeenCalledWith("/loja-encerrada?loja=org-a")
      );
      expect(screen.queryByText("formulário")).toBeNull();
      expect(readClosedStores(window.localStorage)).toEqual([
        { id: "org-a", name: "Loja Azul" },
      ]);
    }
  );
});

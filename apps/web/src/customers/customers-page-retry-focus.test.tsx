// @vitest-environment happy-dom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const list = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    customer: {
      list: (input: unknown, options: unknown) => list(input, options),
    },
  },
}));

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  workerAnswers: () => Promise.resolve(true),
}));

import { StaticOrganizationProvider } from "../lib/current-organization";
import { CustomersPage } from "./customers-page";

const RETRY = { name: "Tentar novamente" };
const TITLE = { level: 1, name: "Clientes" };
const SEARCH = { name: "Buscar cliente" };
const ACTIVE_EMPTY = "Nenhum cliente ainda.";
const ARCHIVED_EMPTY = "Nenhum cliente arquivado.";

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
      <CustomersPage />
    </StaticOrganizationProvider>
  );
}

interface PendingRead {
  settle: () => void;
}

function failThenHold(): PendingRead {
  let settle: () => void = () => undefined;
  list.mockRejectedValueOnce(new Error("falha"));
  list.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        settle = () => resolve({ customers: [] });
      })
  );
  return { settle: () => settle() };
}

beforeEach(() => {
  window.history.replaceState(null, "", "/customers");
  list.mockReset();
  list.mockResolvedValue({ customers: [] });
});

afterEach(() => {
  cleanup();
});

describe("Clientes: o foco depois de Tentar novamente", () => {
  it("leva o foco ao título durante a leitura e o deixa lá quando a lista aparece", async () => {
    const user = userEvent.setup();
    const read = failThenHold();
    renderPage();

    const retry = await screen.findByRole("button", RETRY);
    act(() => retry.focus());
    await user.click(retry);

    const title = screen.getByRole("heading", TITLE);
    await waitFor(() => expect(document.activeElement).toBe(title));
    expect(title.getAttribute("tabindex")).toBe("-1");

    await act(async () => read.settle());
    await screen.findByText(ACTIVE_EMPTY);
    expect(document.activeElement).toBe(title);
  });

  it("não mexe no foco de quem já foi para a busca", async () => {
    failThenHold();
    renderPage();

    const retry = await screen.findByRole("button", RETRY);
    act(() => retry.focus());
    const search = screen.getByRole("searchbox", SEARCH);
    act(() => search.focus());
    act(() => retry.click());

    await waitFor(() => expect(screen.queryByRole("button", RETRY)).toBeNull());
    expect(document.activeElement).toBe(search);
  });

  it("não leva o foco ao título ao abrir a tela nem ao trocar o filtro de estado", async () => {
    const user = userEvent.setup();
    renderPage();

    await screen.findByText(ACTIVE_EMPTY);
    const title = screen.getByRole("heading", TITLE);
    expect(document.activeElement).not.toBe(title);

    await user.click(screen.getByRole("tab", { name: "Arquivados" }));
    await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
    await screen.findByText(ARCHIVED_EMPTY);
    expect(document.activeElement).not.toBe(title);
  });
});

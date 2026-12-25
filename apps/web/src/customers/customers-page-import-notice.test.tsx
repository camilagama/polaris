// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import type { CustomerImportDialogProps } from "./customer-import/customer-import-dialog";
import { CustomersPage } from "./customers-page";

const api = vi.hoisted(() => ({ list: vi.fn() }));
const result = vi.hoisted(() => ({ entered: 0 }));

vi.mock("../lib/orpc", () => ({ orpcClient: { customer: api } }));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));
// the end of an import, with the number of customers that entered
vi.mock("./customer-import/customer-import-dialog", async () => {
  const { useCallback } = await import("react");
  return {
    CustomerImportDialog: ({
      onShowCustomers,
      open,
    }: CustomerImportDialogProps) => {
      const show = useCallback(
        () => onShowCustomers(result.entered),
        [onShowCustomers]
      );
      return open ? (
        <button onClick={show} type="button">
          Ver os clientes
        </button>
      ) : null;
    },
  };
});

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const IMPORTED = /pela planilha/;

async function finishImport(entered: number) {
  result.entered = entered;
  const user = userEvent.setup();
  render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <CustomersPage />
    </StaticOrganizationProvider>
  );
  await user.click(
    await screen.findByRole("button", { name: "Importar planilha" })
  );
  await user.click(
    await screen.findByRole("button", { name: "Ver os clientes" })
  );
}

beforeEach(() => {
  api.list.mockReset();
  api.list.mockResolvedValue({ customers: [] });
});

afterEach(cleanup);

describe("o aviso do que a planilha criou", () => {
  it("não afirma nada quando nenhum cliente entrou", async () => {
    await finishImport(0);

    expect(
      screen.queryByRole("button", { name: "Ver os clientes" })
    ).toBeNull();
    expect(screen.queryByText(IMPORTED)).toBeNull();
  });

  it.each([
    [1, "1 cliente criado pela planilha."],
    [2, "2 clientes criados pela planilha."],
  ])("com %i diz a quantidade no número certo", async (entered, text) => {
    await finishImport(entered);

    expect(await screen.findByText(text)).toBeTruthy();
  });
});

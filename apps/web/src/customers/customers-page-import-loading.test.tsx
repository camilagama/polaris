// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { CustomersPage } from "./customers-page";

const api = vi.hoisted(() => ({ list: vi.fn() }));
const chunk = vi.hoisted(() => ({
  arrive: (): void => undefined,
  loads: 0,
  waiting: Promise.resolve(),
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: { customer: { list: api.list } },
}));
vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionOnline: () => true,
  useConnectionReturn: () => true,
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));
vi.mock("./customer-import/customer-import-dialog", async (importOriginal) => {
  chunk.loads += 1;
  await chunk.waiting;
  return importOriginal();
});

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};

beforeEach(() => {
  chunk.loads = 0;
  chunk.waiting = new Promise<void>((resolve) => {
    chunk.arrive = resolve;
  });
  api.list.mockReset();
  api.list.mockResolvedValue({ customers: [] });
});

afterEach(cleanup);

describe("Importar planilha enquanto o diálogo de Clientes carrega", () => {
  it("fica aria-busy e aria-disabled, um segundo toque não pede de novo, e volta ao normal quando o diálogo abre", async () => {
    render(
      <StaticOrganizationProvider organization={ORGANIZATION}>
        <CustomersPage />
      </StaticOrganizationProvider>
    );
    const button = await screen.findByRole("button", {
      name: "Importar planilha",
    });
    expect(button.hasAttribute("aria-busy")).toBe(false);

    await userEvent.click(button);
    await waitFor(() => expect(button.getAttribute("aria-busy")).toBe("true"));
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(button.textContent).toBe("Importar planilha");

    await userEvent.click(button);
    expect(chunk.loads).toBe(1);
    expect(screen.queryByRole("dialog")).toBeNull();

    chunk.arrive();
    expect(
      await screen.findByRole("dialog", { name: "Importar planilha" })
    ).toBeTruthy();
    expect(chunk.loads).toBe(1);
    expect(button.hasAttribute("aria-busy")).toBe(false);
    expect(button.hasAttribute("aria-disabled")).toBe(false);
  });
});

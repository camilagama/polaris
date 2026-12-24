// @vitest-environment happy-dom
import type { CustomerReadModel } from "@polaris/contracts";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { CustomersPage } from "./customers-page";

const api = vi.hoisted(() => ({
  anonymizeForPrivacy: vi.fn(),
  archive: vi.fn(),
  list: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({ orpcClient: { customer: api } }));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const ana: CustomerReadModel = {
  anonymizedAt: null,
  archivedAt: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  email: null,
  id: "0199c2d0-0000-7000-8000-000000000071",
  name: "Ana Lima",
  notes: null,
  organizationId: ORGANIZATION.id,
  phone: "11900000001",
  status: "active",
  updatedAt: "2026-10-14T12:00:00.000Z",
  version: 1,
};
const bia: CustomerReadModel = {
  ...ana,
  id: "0199c2d0-0000-7000-8000-000000000072",
  name: "Bia Souza",
  phone: "11900000002",
};
const BOX = "Confirmar a anonimização de Ana Lima";
const CONFIRM = "Anonimizar definitivamente";
const REFUSED = "Sua conta não tem acesso a esta loja ou a esta ação.";

async function openBox() {
  const user = userEvent.setup();
  render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <CustomersPage />
    </StaticOrganizationProvider>
  );
  await user.click(
    await screen.findByRole("button", { name: "Mais ações para Ana Lima" })
  );
  await user.click(
    await screen.findByRole("menuitem", { name: "Anonimizar…" })
  );
  await screen.findByRole("group", { name: BOX });
  return user;
}

beforeEach(() => {
  for (const mock of Object.values(api)) {
    mock.mockReset();
  }
  api.list.mockResolvedValue({ customers: [ana, bia] });
});

afterEach(cleanup);

describe("a confirmação de anonimizar na linha", () => {
  it("espera enquanto outra ação está em curso", async () => {
    api.archive.mockReturnValue(new Promise(() => undefined));
    const user = await openBox();
    await user.click(
      screen.getByRole("button", { name: "Mais ações para Bia Souza" })
    );
    await user.click(await screen.findByRole("menuitem", { name: "Arquivar" }));
    const confirm = screen.getByRole("button", { name: CONFIRM });

    expect(confirm.hasAttribute("disabled")).toBe(true);
    await user.click(confirm);

    expect(api.anonymizeForPrivacy).not.toHaveBeenCalled();
  });

  it("Manter cliente devolve o foco ao menu que abriu a confirmação", async () => {
    const user = await openBox();

    await user.click(screen.getByRole("button", { name: "Manter cliente" }));

    const menu = screen.getByRole("button", {
      name: "Mais ações para Ana Lima",
    });
    await waitFor(() => expect(document.activeElement).toBe(menu));
  });

  it("sai da linha depois de confirmada, mesmo quando o servidor recusa", async () => {
    api.anonymizeForPrivacy.mockRejectedValue(
      Object.assign(new Error("forbidden"), {
        code: "FORBIDDEN",
        data: { reason: "forbidden" },
        status: 403,
      })
    );
    const user = await openBox();

    await user.click(screen.getByRole("button", { name: CONFIRM }));

    expect(await screen.findByText(REFUSED)).toBeTruthy();
    expect(screen.queryByRole("group", { name: BOX })).toBeNull();
  });
});

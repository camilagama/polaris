// @vitest-environment happy-dom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const server = vi.hoisted(() => ({
  create: vi.fn(),
  list: vi.fn(),
}));

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionReturn: () => true,
  workerAnswers: () => Promise.resolve(true),
}));
vi.mock("../lib/current-organization", () => ({
  useCurrentOrganization: () => ({
    organization: { role: "owner", timezone: "America/Sao_Paulo" },
    organizationId: "org-a",
  }),
}));
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    paymentProfile: { create: server.create, list: server.list },
  },
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: () => Promise<unknown>) => read(),
}));
vi.mock("../app-shell/screen-title", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../app-shell/screen-title")>()),
  useTabActive: () => true,
}));

const { PaymentProfilesPage } = await import("./payment-profiles-page");

const NAME_FIELD = "Nome da forma de receber";
const NEW_PROFILE = { name: "Nova forma de receber" };
const CREATE = { name: "Criar forma de receber" };
const REFUSED_TEXT =
  "Revise o método, as parcelas, o prazo e os valores das taxas.";

const refused = { code: "BAD_REQUEST", status: 400 };

async function openFormWithName(name: string) {
  fireEvent.click(await screen.findByRole("button", NEW_PROFILE));
  const field = await screen.findByLabelText(NAME_FIELD);
  fireEvent.change(field, { target: { value: name } });
  return field;
}

async function noticeRegion() {
  const text = await screen.findByText(REFUSED_TEXT);
  const region = text.closest('[role="group"]');
  expect(region).not.toBeNull();
  return region as HTMLElement;
}

describe("Formas de receber, foco no aviso de um salvar recusado", () => {
  beforeEach(() => {
    server.create.mockReset();
    server.list.mockReset();
    server.list.mockResolvedValue({ profiles: [] });
  });
  afterEach(cleanup);

  it("um salvar recusado com 400 leva o foco ao aviso do topo, e um segundo foca de novo", async () => {
    server.create.mockRejectedValue(refused);
    render(<PaymentProfilesPage />);
    const field = await openFormWithName("Link de pagamento");

    fireEvent.click(screen.getByRole("button", CREATE));
    const region = await noticeRegion();
    await waitFor(() => expect(document.activeElement).toBe(region));
    expect(server.create).toHaveBeenCalledTimes(1);

    field.focus();
    expect(document.activeElement).toBe(field);

    fireEvent.click(screen.getByRole("button", CREATE));
    await waitFor(() => expect(server.create).toHaveBeenCalledTimes(2));
    const second = await noticeRegion();
    await waitFor(() => expect(document.activeElement).toBe(second));
  });
});

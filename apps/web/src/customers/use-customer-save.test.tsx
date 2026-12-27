// @vitest-environment happy-dom
import type { CustomerReadModel } from "@polaris/contracts";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { CustomersPage } from "./customers-page";
import { toLocalCustomerRow } from "./local-customers";

const api = vi.hoisted(() => ({
  create: vi.fn(),
  findPossibleDuplicates: vi.fn(),
  list: vi.fn(),
}));

/** The copy of this device; null is the screen that reads from the server. */
const device = vi.hoisted(() => ({
  workspace: null as unknown,
}));

vi.mock("../lib/orpc", () => ({ orpcClient: { customer: api } }));
vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  workerAnswers: () => Promise.resolve(true),
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));
vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => device.workspace,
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
  email: "ana@exemplo.com",
  id: "0199c2d0-0000-7000-8000-000000000071",
  name: "Ana Lima",
  notes: null,
  organizationId: ORGANIZATION.id,
  phone: "11900000001",
  status: "active",
  updatedAt: "2026-10-14T12:00:00.000Z",
  version: 1,
};

const EDIT_ANA = /Editar Ana Lima/;
const NAME_LABEL = /^Nome/;
const PHONE_LABEL = /^Telefone/;
const EMAIL_LABEL = /^E-mail/;
const NEW = { name: "Novo cliente" };
const SUBMIT = { name: "Cadastrar cliente" };
const SENDING = { name: "Salvando…" };
const CREATE_ANYWAY = { name: "Criar mesmo assim" };
const SIMILAR = { name: "Já existe cliente parecido" };
const CONTACT_REQUIRED =
  "Informe ao menos um telefone ou e-mail para o cliente.";

const REVIEW_NOTICE =
  "Cadastro existente selecionado para revisão. Nenhum dado foi mesclado.";

type User = ReturnType<typeof userEvent.setup>;

function field(label: RegExp) {
  return screen.getByLabelText<HTMLInputElement>(label);
}

async function openForm() {
  const user = userEvent.setup();
  render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <CustomersPage />
    </StaticOrganizationProvider>
  );
  await user.click(await screen.findByRole("button", NEW));
  await screen.findByRole("dialog", NEW);
  return user;
}

async function fill(
  user: User,
  values: { email?: string; name: string; phone?: string }
) {
  await user.type(field(NAME_LABEL), values.name);
  if (values.phone) {
    await user.type(field(PHONE_LABEL), values.phone);
  }
  if (values.email) {
    await user.type(field(EMAIL_LABEL), values.email);
  }
}

const submit = (user: User) => user.click(screen.getByRole("button", SUBMIT));

beforeEach(() => {
  window.history.replaceState(null, "", "/customers");
  window.sessionStorage.clear();
  window.localStorage.clear();
  for (const mock of Object.values(api)) {
    mock.mockReset();
  }
  device.workspace = null;
  api.list.mockResolvedValue({ customers: [] });
  api.findPossibleDuplicates.mockResolvedValue({ matches: [] });
  api.create.mockResolvedValue({ customer: ana });
});

afterEach(cleanup);

describe("the check for a similar customer", () => {
  it("warns about an e-mail that another customer has on the server", async () => {
    api.findPossibleDuplicates.mockImplementation((input: { email: string }) =>
      Promise.resolve({
        matches:
          input.email === ana.email
            ? [{ customer: ana, matchedBy: ["email"] }]
            : [],
      })
    );
    const user = await openForm();
    await fill(user, { email: "ana@exemplo.com", name: "Ana" });

    await submit(user);

    expect(await screen.findByRole("heading", SIMILAR)).toBeTruthy();
    expect(api.create).not.toHaveBeenCalled();
  });

  it("on the device, counts a phone changed by an edit that is still waiting", async () => {
    const commands = [
      {
        baseVersion: 1,
        commandId: "command-1",
        createdAt: "2026-10-14T12:00:00.000Z",
        payload: {
          customerId: ana.id,
          email: ana.email,
          name: ana.name,
          notes: null,
          phone: "11911112222",
        },
        rejection: null,
        status: "pending",
        type: "customer.update",
      },
    ];
    const enqueue = vi.fn();
    const stores = {
      deviceId: "device-1",
      lease: "lease-1",
      organizationId: ORGANIZATION.id,
      outbox: { enqueue, snapshot: () => Promise.resolve({ commands }) },
      writer: {
        rows: () => Promise.resolve([toLocalCustomerRow(ana)]),
        upsert: () => Promise.resolve(),
      },
    };
    device.workspace = {
      dataVersion: 0,
      online: false,
      runtime: {
        context: () => stores,
        localDataChanged: () => undefined,
        refreshCounts: () => Promise.resolve(),
        syncNow: () => Promise.resolve(),
      },
      stores,
    };
    const user = await openForm();
    await fill(user, { name: "Bia", phone: "11911112222" });

    await submit(user);

    expect(await screen.findByRole("heading", SIMILAR)).toBeTruthy();
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("leaves the focus on 'Fechar' when the person went there during the check", async () => {
    let answer: (value: unknown) => void = () => undefined;
    api.findPossibleDuplicates.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      })
    );
    const user = await openForm();
    await fill(user, { name: "Ana", phone: "11900000001" });
    await submit(user);
    await screen.findByRole("button", SENDING);
    const close = screen.getByRole("button", { name: "Fechar" });
    act(() => close.focus());
    expect(document.activeElement).toBe(close);

    await act(async () => {
      answer({ matches: [{ customer: ana, matchedBy: ["phone"] }] });
      await Promise.resolve();
    });
    await screen.findByRole("heading", SIMILAR);
    // the focus of the panel is asked for on the next turn
    await act(() => new Promise<void>((done) => window.setTimeout(done, 0)));

    expect(document.activeElement).toBe(close);
  });

  it("takes the similar customers away on 'Criar mesmo assim', and checks again after it fails", async () => {
    api.findPossibleDuplicates.mockResolvedValue({
      matches: [{ customer: ana, matchedBy: ["phone"] }],
    });
    api.create.mockRejectedValue(new TypeError("Failed to fetch"));
    const user = await openForm();
    await fill(user, { name: "Ana", phone: "11900000001" });
    await submit(user);

    await user.click(await screen.findByRole("button", CREATE_ANYWAY));
    await screen.findByRole("alert");

    expect(screen.queryByRole("heading", SIMILAR)).toBeNull();
    expect(screen.queryByRole("button", CREATE_ANYWAY)).toBeNull();
    await submit(user);
    await screen.findByRole("heading", SIMILAR);
    expect(api.findPossibleDuplicates).toHaveBeenCalledTimes(2);
    expect(api.create).toHaveBeenCalledTimes(1);
  });
});

describe("what the form says when it cannot save", () => {
  it("marks the phone too when there is neither phone nor e-mail", async () => {
    const user = await openForm();
    await fill(user, { name: "Ana" });

    await submit(user);
    await screen.findByText(CONTACT_REQUIRED);

    const phone = field(PHONE_LABEL);
    expect(phone.getAttribute("aria-invalid")).toBe("true");
    expect(phone.getAttribute("aria-describedby")).toBe(
      "customer-contact-error"
    );
  });

  it("takes the notice of the chosen customer away when the draft that came back has no contact", async () => {
    api.list.mockResolvedValue({ customers: [ana] });
    api.findPossibleDuplicates.mockResolvedValue({
      matches: [{ customer: ana, matchedBy: ["phone"] }],
    });
    const user = userEvent.setup();
    render(
      <StaticOrganizationProvider organization={ORGANIZATION}>
        <CustomersPage />
      </StaticOrganizationProvider>
    );
    const gone = () =>
      waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await user.click(await screen.findByRole("button", { name: EDIT_ANA }));
    await screen.findByRole("dialog", { name: "Editar cliente" });
    await user.clear(field(PHONE_LABEL));
    await user.clear(field(EMAIL_LABEL));
    await user.keyboard("{Escape}");
    await gone();
    await user.click(screen.getByRole("button", NEW));
    await fill(user, { name: "Ana", phone: "11900000001" });
    await submit(user);
    await user.click(
      await screen.findByRole("button", { name: "Usar existente: Ana Lima" })
    );
    await screen.findByText(REVIEW_NOTICE);
    expect(field(PHONE_LABEL).value).toBe("");

    await user.click(screen.getByRole("button", { name: "Salvar alterações" }));
    await screen.findByText(CONTACT_REQUIRED);

    expect(screen.queryByText(REVIEW_NOTICE)).toBeNull();
  });

  it("takes the focus to the alert when the save fails", async () => {
    api.create.mockRejectedValue(new TypeError("Failed to fetch"));
    const user = await openForm();
    await fill(user, { name: "Ana", phone: "11900000001" });

    await submit(user);
    const alert = await screen.findByRole("alert");

    const dialog = screen.getByRole("dialog", NEW);
    await waitFor(() => {
      const active = document.activeElement;
      expect(active?.contains(alert)).toBe(true);
      expect(active).not.toBe(document.body);
      expect(active).not.toBe(dialog);
    });
  });
});

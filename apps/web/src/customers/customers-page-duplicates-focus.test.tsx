// @vitest-environment happy-dom
import type {
  CustomerDuplicateMatchReadModel,
  CustomerReadModel,
} from "@polaris/contracts";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const list = vi.fn();
const findPossibleDuplicates = vi.fn();
const create = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    customer: {
      create: (input: unknown) => create(input),
      findPossibleDuplicates: (input: unknown) => findPossibleDuplicates(input),
      list: (input: unknown) => list(input),
    },
  },
}));

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  workerAnswers: () => Promise.resolve(true),
}));

vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: <T,>(read: (signal: AbortSignal) => Promise<T>) =>
    read(new AbortController().signal),
}));

import { StaticOrganizationProvider } from "../lib/current-organization";
import { CustomersPage } from "./customers-page";

type User = ReturnType<typeof userEvent.setup>;

const NOW = new Date("2026-11-15T15:00:00.000Z");
const organizationId = "org_1";
const NAME_LABEL = /^Nome/;
const PHONE_LABEL = /^Telefone/;
const NOTES_LABEL = /^Observações/;
const HEADING = "Já existe cliente parecido";
const LIVE_SENTENCE =
  "Já existe cliente parecido. Use o que já existe ou crie outro.";
const NEW_BUTTON = { name: "Novo cliente" };
const SUBMIT_BUTTON = { name: "Cadastrar cliente" };
const TYPED_PHONE = "11977776666";

function customer(
  overrides: Partial<CustomerReadModel> = {}
): CustomerReadModel {
  return {
    anonymizedAt: null,
    archivedAt: null,
    createdAt: "2026-10-14T12:00:00.000Z",
    email: null,
    id: "0199c2d0-0000-7000-8000-000000000061",
    name: "Ana Lima",
    notes: null,
    organizationId,
    phone: "11900000001",
    status: "active",
    updatedAt: "2026-10-14T12:00:00.000Z",
    version: 1,
    ...overrides,
  };
}

function match(existing: CustomerReadModel): CustomerDuplicateMatchReadModel {
  return { customer: existing, matchedBy: ["phone"] };
}

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

async function openForm(user: User) {
  render(
    <StaticOrganizationProvider
      organization={{
        id: organizationId,
        name: "Loja do teste",
        role: "owner",
        timezone: "America/Sao_Paulo",
      }}
    >
      <CustomersPage />
    </StaticOrganizationProvider>
  );
  await waitFor(() => expect(list).toHaveBeenCalledTimes(1));
  await user.click(await screen.findByRole("button", NEW_BUTTON));
  await screen.findByRole("dialog");
  await user.type(screen.getByLabelText(NAME_LABEL), "Ana Lima");
  await user.type(screen.getByLabelText(PHONE_LABEL), TYPED_PHONE);
}

/** The check is held open so the test can do what a person does while it runs. */
function holdCheck() {
  const held = deferred<{ matches: CustomerDuplicateMatchReadModel[] }>();
  findPossibleDuplicates.mockImplementation(() => held.promise);
  return held;
}

const releaseWithMatch = (
  held: ReturnType<typeof holdCheck>,
  matches = [match(customer({ id: "other", name: "Ana Souza" }))]
) => held.resolve({ matches });

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  window.history.replaceState(null, "", "/customers");
  list.mockImplementation(() => Promise.resolve({ customers: [] }));
  create.mockImplementation(() => Promise.resolve({ customer: customer() }));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("CustomersPage: focus when the duplicates check finds a match", () => {
  it("puts the focus on the panel heading when the submit button let it go", async () => {
    const user = userEvent.setup();
    await openForm(user);
    const held = holdCheck();

    await user.click(screen.getByRole("button", SUBMIT_BUTTON));
    const sending = await screen.findByRole("button", { name: "Salvando…" });
    // the browser drops the focus of a control that turns disabled; happy-dom keeps it
    (sending as HTMLElement).blur();
    releaseWithMatch(held);

    const heading = await screen.findByText(HEADING, { selector: "h3" });
    await waitFor(() => expect(document.activeElement).toBe(heading));
    expect(heading.getAttribute("tabindex")).toBe("-1");
    expect(heading.className).toContain("focus-ring");
  });

  it("puts the focus on the heading when it fell on the dialog itself", async () => {
    const user = userEvent.setup();
    await openForm(user);
    const held = holdCheck();

    await user.click(screen.getByRole("button", SUBMIT_BUTTON));
    await screen.findByRole("button", { name: "Salvando…" });
    const dialog = screen.getByRole("dialog");
    dialog.focus();
    expect(document.activeElement).toBe(dialog);
    releaseWithMatch(held);

    const heading = await screen.findByText(HEADING, { selector: "h3" });
    await waitFor(() => expect(document.activeElement).toBe(heading));
  });

  it("puts the focus on the heading when it is still on the submit button", async () => {
    const user = userEvent.setup();
    await openForm(user);
    const held = holdCheck();

    await user.click(screen.getByRole("button", SUBMIT_BUTTON));
    await screen.findByRole("button", { name: "Salvando…" });
    releaseWithMatch(held);

    const heading = await screen.findByText(HEADING, { selector: "h3" });
    await waitFor(() => expect(document.activeElement).toBe(heading));
  });

  it("leaves the focus on Observações when the person went there during the check", async () => {
    const user = userEvent.setup();
    await openForm(user);
    const held = holdCheck();

    await user.click(screen.getByRole("button", SUBMIT_BUTTON));
    await screen.findByRole("button", { name: "Salvando…" });
    const notes = screen.getByLabelText(NOTES_LABEL);
    await user.click(notes);
    expect(document.activeElement).toBe(notes);
    releaseWithMatch(held);

    await screen.findByText(HEADING, { selector: "h3" });
    await act(() => new Promise<void>((done) => window.setTimeout(done, 0)));
    expect(document.activeElement).toBe(notes);
  });

  it("never lands on a button that chooses for the person", async () => {
    const user = userEvent.setup();
    await openForm(user);
    const held = holdCheck();

    await user.click(screen.getByRole("button", SUBMIT_BUTTON));
    await screen.findByRole("button", { name: "Salvando…" });
    releaseWithMatch(held);

    const heading = await screen.findByText(HEADING, { selector: "h3" });
    await waitFor(() => expect(document.activeElement).toBe(heading));
    expect(document.activeElement).not.toBe(
      screen.getByRole("button", { name: "Criar mesmo assim" })
    );
    expect(document.activeElement?.tagName).not.toBe("BUTTON");
  });

  it("says the sentence of the live region once", async () => {
    const user = userEvent.setup();
    await openForm(user);
    const held = holdCheck();

    await user.click(screen.getByRole("button", SUBMIT_BUTTON));
    await screen.findByRole("button", { name: "Salvando…" });
    releaseWithMatch(held);

    await screen.findByText(HEADING, { selector: "h3" });
    const regions = screen
      .getAllByRole("status")
      .filter((region) => region.textContent === LIVE_SENTENCE);
    expect(regions).toHaveLength(1);
  });
});

describe("CustomersPage: no match", () => {
  it("closes the form as before and the notice takes the focus", async () => {
    findPossibleDuplicates.mockImplementation(() =>
      Promise.resolve({ matches: [] })
    );
    const user = userEvent.setup();
    await openForm(user);

    await user.click(screen.getByRole("button", SUBMIT_BUTTON));

    expect(
      await screen.findByText("Cliente “Ana Lima” cadastrado.")
    ).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.queryByText(HEADING)).toBeNull();
    expect(create).toHaveBeenCalledTimes(1);
  });
});

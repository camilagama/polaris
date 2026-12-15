// @vitest-environment happy-dom
import type { CustomerReadModel } from "@polaris/contracts";
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const list = vi.fn();
const findPossibleDuplicates = vi.fn();
const create = vi.fn();
const pause = vi.fn<(ms: number) => Promise<void>>();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    customer: {
      create: (input: unknown) => create(input),
      findPossibleDuplicates: (input: unknown, options: unknown) =>
        findPossibleDuplicates(input, options),
      list: (input: unknown) => list(input),
    },
  },
}));

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  workerAnswers: () => Promise.resolve(true),
}));

vi.mock("../lib/read-with-retry", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("../lib/read-with-retry")>();
  return {
    ...original,
    readWithRetry: (
      read: Parameters<typeof original.readWithRetry>[0],
      options: Parameters<typeof original.readWithRetry>[1]
    ) =>
      original.readWithRetry(read, {
        ...options,
        isOnline: () => true,
        mayRetry: () => true,
        wait: (ms) => pause(ms),
      }),
  };
});

import { StaticOrganizationProvider } from "../lib/current-organization";
import { CustomersPage } from "./customers-page";

type User = ReturnType<typeof userEvent.setup>;

const organizationId = "org_1";
const NAME_LABEL = /^Nome/;
const PHONE_LABEL = /^Telefone/;
const NEW_BUTTON = { name: "Novo cliente" };
const SUBMIT_BUTTON = { name: "Cadastrar cliente" };
const SAVING_BUTTON = { name: "Salvando…" };
const CHECK_UNAVAILABLE =
  "Não foi possível verificar possíveis clientes repetidos. Tente novamente antes de salvar.";
const CHECK_UNAUTHORIZED = "Não foi possível conferir se o cliente já existe.";
const BIA_NOTICE = "Cliente “Bia Souza” cadastrado.";

const noAnswer = () => new TypeError("Failed to fetch");
const unauthorized = () =>
  Object.assign(new Error("UNAUTHORIZED"), {
    code: "UNAUTHORIZED",
    data: undefined,
    defined: false,
    status: 401,
  });

function bia(): CustomerReadModel {
  return {
    anonymizedAt: null,
    archivedAt: null,
    createdAt: "2026-10-14T12:00:00.000Z",
    email: null,
    id: "0199c2d0-0000-7000-8000-000000000062",
    name: "Bia Souza",
    notes: null,
    organizationId,
    phone: "11900000002",
    status: "active",
    updatedAt: "2026-10-14T12:00:00.000Z",
    version: 1,
  };
}

function deferred() {
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>((done) => {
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
  await user.type(screen.getByLabelText(NAME_LABEL), "Bia Souza");
  await user.type(screen.getByLabelText(PHONE_LABEL), "11900000002");
}

beforeEach(() => {
  vi.useFakeTimers({
    now: new Date("2026-11-15T15:00:00.000Z"),
    toFake: ["Date"],
  });
  window.history.replaceState(null, "", "/customers");
  list.mockReset();
  list.mockResolvedValue({ customers: [] });
  findPossibleDuplicates.mockReset();
  findPossibleDuplicates.mockResolvedValue({ matches: [] });
  create.mockReset();
  create.mockResolvedValue({ customer: bia() });
  pause.mockReset();
  pause.mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("CustomersPage: a conferência de repetidos tenta de novo", () => {
  it("a 1ª conferência falha de forma passageira e a 2ª responde vazia: o cliente é criado uma vez e nenhum erro aparece", async () => {
    findPossibleDuplicates
      .mockRejectedValueOnce(noAnswer())
      .mockResolvedValueOnce({ matches: [] });
    const user = userEvent.setup();
    await openForm(user);

    await user.click(screen.getByRole("button", SUBMIT_BUTTON));

    expect(await screen.findByText(BIA_NOTICE)).toBeTruthy();
    expect(findPossibleDuplicates).toHaveBeenCalledTimes(2);
    expect(pause).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("três falhas passageiras: aparece o aviso de que não foi possível verificar, o que foi digitado fica e create não é chamado", async () => {
    findPossibleDuplicates.mockRejectedValue(noAnswer());
    const user = userEvent.setup();
    await openForm(user);

    await user.click(screen.getByRole("button", SUBMIT_BUTTON));

    const dialog = screen.getByRole("dialog");
    expect(await within(dialog).findByText(CHECK_UNAVAILABLE)).toBeTruthy();
    expect(findPossibleDuplicates).toHaveBeenCalledTimes(3);
    expect(create).not.toHaveBeenCalled();
    expect((screen.getByLabelText(NAME_LABEL) as HTMLInputElement).value).toBe(
      "Bia Souza"
    );
    expect((screen.getByLabelText(PHONE_LABEL) as HTMLInputElement).value).toBe(
      "11900000002"
    );
    expect(screen.getByRole("button", SUBMIT_BUTTON)).toBeTruthy();
  });

  it("uma recusa definitiva (401) é uma chamada só, com o aviso de sessão", async () => {
    findPossibleDuplicates.mockRejectedValue(unauthorized());
    const user = userEvent.setup();
    await openForm(user);

    await user.click(screen.getByRole("button", SUBMIT_BUTTON));

    const dialog = screen.getByRole("dialog");
    expect(await within(dialog).findByText(CHECK_UNAUTHORIZED)).toBeTruthy();
    expect(findPossibleDuplicates).toHaveBeenCalledTimes(1);
    expect(pause).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it("durante as tentativas o botão fica em 'Salvando…' e um segundo toque não cria nada", async () => {
    const waiting = deferred();
    pause.mockReturnValue(waiting.promise);
    findPossibleDuplicates
      .mockRejectedValueOnce(noAnswer())
      .mockResolvedValueOnce({ matches: [] });
    const user = userEvent.setup();
    await openForm(user);

    await user.click(screen.getByRole("button", SUBMIT_BUTTON));
    await waitFor(() => expect(pause).toHaveBeenCalledTimes(1));

    const saving = screen.getByRole(
      "button",
      SAVING_BUTTON
    ) as HTMLButtonElement;
    expect(saving.disabled).toBe(true);
    await user.click(saving);
    expect(findPossibleDuplicates).toHaveBeenCalledTimes(1);
    expect(create).not.toHaveBeenCalled();

    waiting.resolve();

    expect(await screen.findByText(BIA_NOTICE)).toBeTruthy();
    expect(findPossibleDuplicates).toHaveBeenCalledTimes(2);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("passa o signal da tentativa para a conferência", async () => {
    const user = userEvent.setup();
    await openForm(user);

    await user.click(screen.getByRole("button", SUBMIT_BUTTON));

    await screen.findByText(BIA_NOTICE);
    const options = findPossibleDuplicates.mock.calls[0]?.[1] as {
      signal: AbortSignal;
    };
    expect(options.signal).toBeInstanceOf(AbortSignal);
  });
});

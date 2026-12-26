// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CHANGE_FAULT_UNKNOWN } from "../lib/rpc-error";
import { hasUnsentWork } from "../lib/unsent-work";

const server = vi.hoisted(() => ({ get: vi.fn(), save: vi.fn() }));

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionReturn: () => true,
}));
vi.mock("../lib/current-organization", () => ({
  useCurrentOrganization: () => ({
    organization: { role: "owner", timezone: "America/Sao_Paulo" },
    organizationId: "0199c2d0-0000-7000-8000-00000000a001",
  }),
}));
vi.mock("../lib/orpc", () => ({
  orpcClient: { stockSettings: { get: server.get, save: server.save } },
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: () => Promise<unknown>) => read(),
}));
vi.mock("../app-shell/screen-title", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../app-shell/screen-title")>()),
  useTabActive: () => true,
}));

const { StockAlertTab } = await import("./stock-alert-tab");

const FIELD = "Avisar quando restarem até";
const SAVE = { name: "Salvar alterações" };
const OUT_OF_RANGE =
  "Informe um número inteiro de 1 a 9999, ou deixe vazio para não avisar.";
const NOTICE = /Aviso ligado/;

const answered = (lowStockThreshold: number) => ({
  changed: true,
  lowStockThreshold,
});

const refused = (code: string, status: number) =>
  Object.assign(new Error(code), { code, status });

async function openWith(lowStockThreshold: number) {
  server.get.mockResolvedValue({ lowStockThreshold });
  await act(async () => {
    await Promise.resolve(render(<StockAlertTab />));
  });
  return screen.getByLabelText<HTMLInputElement>(FIELD);
}

function type(input: HTMLInputElement, value: string) {
  fireEvent.change(input, { target: { value } });
}

/** A click on the button, whatever it says at the moment: it reads "Salvando…" while a save is out. */
async function submit(name: string | RegExp = SAVE.name) {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
    await Promise.resolve();
  });
}

function holdNextSave() {
  let resolve: (value: unknown) => void = () => undefined;
  server.save.mockReturnValueOnce(
    new Promise((done) => {
      resolve = done;
    })
  );
  return (value: unknown) =>
    act(async () => {
      await Promise.resolve(resolve(value));
    });
}

beforeEach(() => {
  localStorage.clear();
  server.get.mockReset();
  server.save.mockReset();
});

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe("Estoque nas Configurações, a frase de um salvar que falhou", () => {
  it.each([
    { error: () => new TypeError("Failed to fetch"), name: "sem resposta" },
    { error: () => refused("INTERNAL_SERVER_ERROR", 500), name: "500" },
  ])("$name: diz que pode ter sido salvo", async ({ error }) => {
    server.save.mockRejectedValue(error());
    type(await openWith(3), "5");

    await submit();

    expect(screen.getByRole("alert").textContent).toBe(CHANGE_FAULT_UNKNOWN);
  });

  it("o servidor recusa o número: diz a faixa aceita", async () => {
    server.save.mockRejectedValue(refused("BAD_REQUEST", 400));
    type(await openWith(3), "5");

    await submit();

    expect(screen.getByRole("alert").textContent).toBe(OUT_OF_RANGE);
  });

  it("mexer no campo tira o erro do salvar", async () => {
    server.save.mockRejectedValue(refused("FORBIDDEN", 403));
    const input = await openWith(3);
    type(input, "5");
    await submit();
    expect(screen.getByRole("alert")).toBeTruthy();

    type(input, "6");

    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("Estoque nas Configurações, salvar outra vez sem mexer no campo", () => {
  it("um segundo toque enquanto salva não manda outro pedido", async () => {
    const answer = holdNextSave();
    type(await openWith(3), "5");
    await submit();

    await submit("Salvando…");

    expect(server.save).toHaveBeenCalledTimes(1);
    await answer(answered(5));
  });

  it("o 'Aviso ligado' anterior sai, e não fica ao lado do erro novo", async () => {
    server.save
      .mockResolvedValueOnce(answered(5))
      .mockRejectedValueOnce(refused("FORBIDDEN", 403));
    type(await openWith(3), "5");
    await submit();
    expect(screen.getByRole("status").textContent).toMatch(NOTICE);

    await submit();

    expect(screen.getByRole("alert")).toBeTruthy();
    expect(screen.queryByText(NOTICE)).toBeNull();
  });

  it("o erro anterior sai enquanto salva e não fica ao lado do sucesso", async () => {
    server.save.mockRejectedValueOnce(refused("FORBIDDEN", 403));
    type(await openWith(3), "5");
    await submit();
    const answer = holdNextSave();

    await submit();
    expect(screen.queryByRole("alert")).toBeNull();
    await answer(answered(5));

    expect(screen.getByRole("status").textContent).toMatch(NOTICE);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("Estoque nas Configurações, o campo depois de salvar", () => {
  it("mostra o número que o servidor guardou e não fica como não salvo", async () => {
    server.save.mockResolvedValue(answered(5));
    const input = await openWith(3);
    type(input, "05");

    await submit();

    expect(input.value).toBe("5");
    expect(hasUnsentWork()).toBe(false);
  });
});

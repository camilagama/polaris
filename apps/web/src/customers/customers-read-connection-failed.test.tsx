// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { customerErrorMessage } from "./customers-model";
import { CustomersPage } from "./customers-page";

const list = vi.hoisted(() => vi.fn());

/** The copy of this device; null is the screen without the offline runtime, which reads the server. */
const device = vi.hoisted(() => {
  const rows = vi.fn();
  return {
    local: {
      dataVersion: 0,
      online: true,
      runtime: {},
      stores: {
        outbox: { snapshot: () => Promise.resolve({ commands: [] }) },
        writer: { rows },
      },
    },
    rows,
    workspace: null as object | null,
  };
});

vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => device.workspace,
}));
vi.mock("../lib/orpc", () => ({ orpcClient: { customer: { list } } }));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));

const CONNECTION_FAILED =
  "Não foi possível carregar os clientes: a conexão falhou. Tente novamente.";
const LOAD_FAILED = "Não foi possível carregar os clientes. Tente novamente.";

/** What `fetch` throws when the request never got an answer. */
const noAnswer = () => new TypeError("Failed to fetch");

/** The alert draws the sentence and the button that asks for another try. */
async function alertSentence() {
  const alert = await screen.findByRole("alert");
  return alert.textContent;
}

function renderPage() {
  render(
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

beforeEach(() => {
  list.mockReset();
  device.rows.mockReset();
  device.workspace = null;
});
afterEach(cleanup);

describe("Clientes: a leitura da lista no servidor", () => {
  it("sem resposta, diz que a conexão falhou", async () => {
    list.mockRejectedValue(noAnswer());
    renderPage();

    expect(await alertSentence()).toContain(
      "Não foi possível carregar os clientes: a conexão falhou."
    );
  });

  it("a frase inteira é a do corte", () => {
    expect(customerErrorMessage(noAnswer(), "load")).toBe(CONNECTION_FAILED);
  });

  it("com um erro 500, mantém o texto de antes", () => {
    expect(
      customerErrorMessage(
        { code: "INTERNAL_SERVER_ERROR", status: 500 },
        "load"
      )
    ).toBe(LOAD_FAILED);
  });
});

describe("Clientes: a leitura da cópia do aparelho", () => {
  it("um TypeError não fala em conexão", async () => {
    device.workspace = device.local;
    device.rows.mockRejectedValue(noAnswer());
    renderPage();

    const text = await alertSentence();
    expect(text).toContain("Não foi possível carregar os clientes.");
    expect(text).not.toContain("conexão");
    expect(list).not.toHaveBeenCalled();
  });
});

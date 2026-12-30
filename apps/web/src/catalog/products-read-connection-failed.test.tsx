// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TabPanelScope } from "../app-shell/screen-title";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { productErrorMessage } from "./product-errors";
import { ProductsPage } from "./products-page";

const server = vi.hoisted(() => ({
  categoryList: vi.fn(),
  productList: vi.fn(),
  readPlan: vi.fn(),
}));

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
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    billing: { readPlan: server.readPlan },
    category: { list: server.categoryList },
    product: { list: server.productList },
  },
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));

const CONNECTION_FAILED =
  "Não foi possível carregar os produtos: a conexão falhou. Tente novamente.";
const LOAD_FAILED = "Não foi possível carregar os produtos. Tente novamente.";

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
      <TabPanelScope>
        <ProductsPage />
      </TabPanelScope>
    </StaticOrganizationProvider>
  );
}

beforeEach(() => {
  for (const mock of Object.values(server)) {
    mock.mockReset();
  }
  server.categoryList.mockResolvedValue({ categories: [] });
  server.readPlan.mockRejectedValue(new Error("no plan"));
  device.rows.mockReset();
  device.workspace = null;
});
afterEach(cleanup);

describe("Produtos: a leitura da lista no servidor", () => {
  it("sem resposta, diz que a conexão falhou", async () => {
    server.productList.mockRejectedValue(noAnswer());
    renderPage();

    expect(await alertSentence()).toContain(
      "Não foi possível carregar os produtos: a conexão falhou."
    );
  });

  it("a frase inteira é a do corte", () => {
    expect(productErrorMessage(noAnswer())).toBe(CONNECTION_FAILED);
  });

  it("com um erro 500, mantém o texto de antes", () => {
    expect(
      productErrorMessage({ code: "INTERNAL_SERVER_ERROR", status: 500 })
    ).toBe(LOAD_FAILED);
  });
});

describe("Produtos: a leitura da cópia do aparelho", () => {
  it("um TypeError não fala em conexão", async () => {
    device.workspace = device.local;
    device.rows.mockRejectedValue(noAnswer());
    renderPage();

    const text = await alertSentence();
    expect(text).toContain("Não foi possível carregar os produtos.");
    expect(text).not.toContain("conexão");
    expect(server.productList).not.toHaveBeenCalled();
  });
});

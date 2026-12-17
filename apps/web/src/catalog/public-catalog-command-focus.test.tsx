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
  list: vi.fn(),
  publishProducts: vi.fn(),
  saveProfile: vi.fn(),
  setPublished: vi.fn(),
  setup: vi.fn(),
  unpublishProducts: vi.fn(),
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
    product: { list: server.list },
    publicCatalog: {
      publishProducts: server.publishProducts,
      saveProfile: server.saveProfile,
      setPublished: server.setPublished,
      setup: server.setup,
      unpublishProducts: server.unpublishProducts,
    },
  },
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: () => Promise<unknown>) => read(),
}));
vi.mock("../app-shell/screen-title", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../app-shell/screen-title")>()),
  useTabActive: () => true,
}));

const { PublicCatalogPage } = await import("./public-catalog-page");

const MUG = "7f3a9c1e-2b4d-4e6f-8a1b-3c5d7e9f0a12";
const SHIRT = "1d2c3b4a-5e6f-4a7b-9c8d-0e1f2a3b4c5d";
const PRODUCTS = [
  { id: SHIRT, name: "Camiseta" },
  { id: MUG, name: "Caneca" },
];

function setupWith(published: boolean, shown: string[]) {
  return {
    enabled: true,
    profile: {
      description: null,
      instagram: null,
      publicName: "Loja",
      published,
      slug: "loja",
      version: 2,
      whatsapp: null,
    },
    publicOrigin: "https://catalogo.example",
    publishedProductIds: shown,
  };
}

const refusal = (reason: string, code: string) =>
  Object.assign(new Error(reason), { code, data: { reason }, status: 409 });

const productSwitch = (name: string) =>
  screen.getByRole("switch", { name: `Mostrar ${name} no catálogo` });
const button = (name: string) => screen.getByRole("button", { name });
const hasFocus = (element: HTMLElement) => () =>
  expect(document.activeElement).toBe(element);

/**
 * O navegador solta o foco de um controle que desliga sob ele; o happy-dom não solta (`blur` de um `disabled` não faz
 * nada). Um botão descartável recebe o foco e sai da página, e o foco cai no corpo, como no navegador.
 */
function dropFocus() {
  const probe = document.createElement("button");
  document.body.append(probe);
  probe.focus();
  probe.blur();
  probe.remove();
  expect(document.activeElement).toBe(document.body);
}

/** Aperta o controle com o foco nele, como o teclado faz; o controle desliga durante o comando e o foco cai no corpo. */
function press(element: HTMLElement) {
  element.focus();
  fireEvent.click(element);
  dropFocus();
}

async function openPage() {
  render(<PublicCatalogPage />);
  await screen.findByRole("list", { name: "Produtos do catálogo" });
}

describe("o foco depois de um comando do catálogo público", () => {
  beforeEach(() => {
    for (const mock of Object.values(server)) {
      mock.mockReset();
    }
    server.list.mockResolvedValue({ products: PRODUCTS });
    server.unpublishProducts.mockResolvedValue({ unpublished: 1 });
    server.publishProducts.mockResolvedValue({ published: 1 });
    server.setPublished.mockResolvedValue({});
    server.saveProfile.mockResolvedValue({});
  });
  afterEach(cleanup);

  it("o interruptor do produto recebe o foco de volta depois da releitura", async () => {
    server.setup
      .mockResolvedValueOnce(setupWith(false, [SHIRT, MUG]))
      .mockResolvedValue(setupWith(false, [SHIRT]));
    await openPage();
    const mug = productSwitch("Caneca");

    press(mug);

    await waitFor(hasFocus(mug));
    expect(mug.getAttribute("aria-checked")).toBe("false");
  });

  it("ligar o catálogo devolve o foco ao botão, que agora diz Desligar", async () => {
    server.setup
      .mockResolvedValueOnce(setupWith(false, []))
      .mockResolvedValue(setupWith(true, []));
    await openPage();
    const turnOn = button("Ligar catálogo");

    press(turnOn);

    await waitFor(hasFocus(turnOn));
    expect(turnOn.textContent).toBe("Desligar catálogo");
  });

  it("desligar o catálogo devolve o foco ao botão, que agora diz Ligar", async () => {
    server.setup
      .mockResolvedValueOnce(setupWith(true, []))
      .mockResolvedValue(setupWith(false, []));
    await openPage();
    const turnOff = button("Desligar catálogo");

    press(turnOff);

    await waitFor(hasFocus(turnOff));
    expect(turnOff.textContent).toBe("Ligar catálogo");
  });

  it("mostrar um produto devolve o foco ao interruptor, que agora está ligado", async () => {
    server.setup
      .mockResolvedValueOnce(setupWith(false, [SHIRT]))
      .mockResolvedValue(setupWith(false, [SHIRT, MUG]));
    await openPage();
    const mug = productSwitch("Caneca");
    expect(mug.getAttribute("aria-checked")).toBe("false");

    press(mug);

    await waitFor(hasFocus(mug));
    expect(mug.getAttribute("aria-checked")).toBe("true");
  });

  it("salvar o perfil devolve o foco ao botão de salvar", async () => {
    server.setup.mockResolvedValue(setupWith(false, []));
    await openPage();
    fireEvent.change(screen.getByLabelText("Nome público"), {
      target: { value: "Loja nova" },
    });
    const save = button("Salvar alterações");

    press(save);

    await screen.findByText("Perfil salvo.");
    await waitFor(hasFocus(save));
  });

  it("Mostrar todos, que desliga com o sucesso, passa o foco a Tirar todos", async () => {
    server.setup
      .mockResolvedValueOnce(setupWith(false, [SHIRT]))
      .mockResolvedValue(setupWith(false, [SHIRT, MUG]));
    await openPage();

    press(button("Mostrar todos"));

    await waitFor(hasFocus(button("Tirar todos")));
    expect((button("Mostrar todos") as HTMLButtonElement).disabled).toBe(true);
  });

  it("Tirar todos, que desliga com o sucesso, passa o foco a Mostrar todos", async () => {
    server.setup
      .mockResolvedValueOnce(setupWith(false, [SHIRT, MUG]))
      .mockResolvedValue(setupWith(false, []));
    await openPage();

    press(button("Tirar todos"));

    await waitFor(hasFocus(button("Mostrar todos")));
    expect((button("Tirar todos") as HTMLButtonElement).disabled).toBe(true);
  });

  it("o produto que não volta na releitura leva o foco ao título da tela", async () => {
    server.setup.mockResolvedValue(setupWith(false, [SHIRT, MUG]));
    server.list
      .mockResolvedValueOnce({ products: PRODUCTS })
      .mockResolvedValue({ products: [PRODUCTS[0]] });
    await openPage();

    press(productSwitch("Caneca"));

    await waitFor(
      hasFocus(screen.getByRole("heading", { name: "Catálogo público" }))
    );
  });

  it("um comando recusado devolve o foco ao controle apertado", async () => {
    server.setup.mockResolvedValue(setupWith(false, []));
    server.setPublished.mockRejectedValue(
      refusal("version_conflict", "CONFLICT")
    );
    await openPage();
    const turnOn = button("Ligar catálogo");

    press(turnOn);

    await waitFor(() =>
      expect(
        screen.getAllByRole("alert").some((alert) => alert.textContent)
      ).toBe(true)
    );
    await waitFor(hasFocus(turnOn));
  });

  it("o erro de um campo leva o foco ao campo, não ao botão", async () => {
    server.setup.mockResolvedValue(setupWith(false, []));
    server.saveProfile.mockRejectedValue(
      refusal("public_catalog_slug_taken", "CONFLICT")
    );
    await openPage();
    fireEvent.change(screen.getByLabelText("Nome público"), {
      target: { value: "Loja nova" },
    });

    press(button("Salvar alterações"));

    await screen.findByText(
      "O perfil não foi salvo. Corrija o campo indicado acima."
    );
    await waitFor(hasFocus(screen.getByLabelText("Endereço")));
    await waitFor(() =>
      expect((button("Salvar alterações") as HTMLButtonElement).disabled).toBe(
        false
      )
    );
    expect(document.activeElement).toBe(screen.getByLabelText("Endereço"));
  });

  it("Enter num campo, com o erro em outro campo, deixa o foco no campo do erro", async () => {
    server.setup.mockResolvedValue(setupWith(false, []));
    server.saveProfile.mockRejectedValue(
      refusal("public_catalog_slug_taken", "CONFLICT")
    );
    await openPage();
    const name = screen.getByLabelText("Nome público");
    fireEvent.change(name, { target: { value: "Loja nova" } });
    name.focus();
    fireEvent.submit(name.closest("form") as HTMLFormElement);

    await waitFor(hasFocus(screen.getByLabelText("Endereço")));
    await waitFor(() =>
      expect((button("Salvar alterações") as HTMLButtonElement).disabled).toBe(
        false
      )
    );
    expect(document.activeElement).toBe(screen.getByLabelText("Endereço"));
  });

  it("quem foi a outro controle durante o comando fica nele", async () => {
    server.setup
      .mockResolvedValueOnce(setupWith(false, [SHIRT, MUG]))
      .mockResolvedValue(setupWith(false, [SHIRT]));
    await openPage();
    const mug = productSwitch("Caneca");
    mug.focus();
    fireEvent.click(mug);
    const search = screen.getByLabelText("Buscar produto");
    search.focus();

    await screen.findByText("Produtos fora do catálogo.");
    await waitFor(() =>
      expect(mug.getAttribute("aria-disabled") === "true").toBe(false)
    );
    expect(document.activeElement).toBe(search);
  });
});

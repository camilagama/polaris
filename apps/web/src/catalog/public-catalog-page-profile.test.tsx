// @vitest-environment happy-dom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CHANGE_OUTCOME_UNKNOWN } from "../lib/rpc-error";
import { publicCatalogErrorMessage } from "./public-catalog-errors";
import { profileDraftProblem } from "./public-catalog-model";

const server = vi.hoisted(() => ({
  connection: { answers: true, online: true },
  list: vi.fn(),
  saveProfile: vi.fn(),
  setup: vi.fn(),
}));

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionReturn: () => server.connection.online,
  workerAnswers: () => Promise.resolve(server.connection.answers),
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
      saveProfile: server.saveProfile,
      setup: server.setup,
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

const SAVED_NOTICE = "Perfil salvo.";
const FIELD_SUMMARY = "O perfil não foi salvo. Corrija o campo indicado acima.";

function setupWith(profile: { description: string | null; version: number }) {
  return {
    enabled: true,
    profile: {
      description: profile.description,
      instagram: null,
      publicName: "Loja",
      published: false,
      slug: "loja",
      version: profile.version,
      whatsapp: null,
    },
    publicOrigin: "https://catalogo.example",
    publishedProductIds: [],
  };
}

const NO_PROFILE = {
  enabled: true,
  profile: null,
  publicOrigin: "https://catalogo.example",
  publishedProductIds: [],
};

const DESCRIPTION = /^Descrição/;

function type(label: string | RegExp, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

function fieldValue(label: string | RegExp) {
  return (screen.getByLabelText(label) as HTMLInputElement).value;
}

function underAddress(message: string) {
  const input = screen.getByLabelText("Endereço");
  expect(input.getAttribute("aria-invalid")).toBe("true");
  const ids = (input.getAttribute("aria-describedby") ?? "").split(" ");
  const texts = ids.map((id) => document.getElementById(id)?.textContent);
  expect(texts).toContain(message);
}

function slugTakenError() {
  return Object.assign(new Error("x"), {
    code: "CONFLICT",
    data: { reason: "public_catalog_slug_taken" },
    status: 409,
  });
}

describe("salvar o perfil do catálogo público na página", () => {
  beforeEach(() => {
    server.connection.online = true;
    server.connection.answers = true;
    server.list.mockReset();
    server.saveProfile.mockReset();
    server.setup.mockReset();
    server.list.mockResolvedValue({ products: [] });
    server.saveProfile.mockResolvedValue({});
  });
  afterEach(cleanup);

  it("perfil novo: manda o digitado limpo, sem versão, avisa que salvou e lê a loja de novo", async () => {
    server.setup
      .mockResolvedValueOnce(NO_PROFILE)
      .mockResolvedValueOnce(setupWith({ description: null, version: 1 }));
    render(<PublicCatalogPage />);
    await screen.findByRole("button", { name: "Criar perfil" });

    type("Nome público", "  Loja da Ana  ");
    type("Endereço", "Loja-Ana");
    fireEvent.click(screen.getByRole("button", { name: "Criar perfil" }));

    await screen.findByText(SAVED_NOTICE);
    expect(server.saveProfile).toHaveBeenCalledTimes(1);
    const sent = server.saveProfile.mock.calls[0]?.[0] as Record<
      string,
      unknown
    >;
    expect(sent).toEqual({
      description: null,
      instagram: null,
      organizationId: "org-a",
      publicName: "Loja da Ana",
      slug: "loja-ana",
      whatsapp: null,
    });
    expect("expectedVersion" in sent).toBe(false);
    await waitFor(() => expect(server.setup).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(fieldValue("Nome público")).toBe("Loja"));
    expect(fieldValue("Endereço")).toBe("loja");
  });

  it("perfil existente: manda a versão lida e o texto novo; sem mudança o botão não salva", async () => {
    server.setup
      .mockResolvedValueOnce(setupWith({ description: null, version: 2 }))
      .mockResolvedValueOnce(setupWith({ description: "Roupas", version: 3 }));
    render(<PublicCatalogPage />);
    const save = await screen.findByRole("button", {
      name: "Salvar alterações",
    });

    expect(save.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(save);
    expect(server.saveProfile).not.toHaveBeenCalled();

    type(DESCRIPTION, "Roupas");
    fireEvent.click(screen.getByRole("button", { name: "Salvar alterações" }));

    await screen.findByText(SAVED_NOTICE);
    expect(server.saveProfile).toHaveBeenCalledTimes(1);
    expect(server.saveProfile).toHaveBeenCalledWith({
      description: "Roupas",
      expectedVersion: 2,
      instagram: null,
      organizationId: "org-a",
      publicName: "Loja",
      slug: "loja",
      whatsapp: null,
    });
  });

  it("endereço recusado pela conferência local: não vai ao servidor, diz sob o campo, foca nele e some ao digitar", async () => {
    server.setup.mockResolvedValue(NO_PROFILE);
    render(<PublicCatalogPage />);
    await screen.findByRole("button", { name: "Criar perfil" });

    type("Nome público", "Loja da Ana");
    type("Endereço", "ab");
    const refused = profileDraftProblem({
      description: "",
      instagram: "",
      publicName: "Loja da Ana",
      slug: "ab",
      whatsapp: "",
    });
    expect(refused?.field).toBe("slug");
    const message = refused?.message ?? "";
    fireEvent.click(screen.getByRole("button", { name: "Criar perfil" }));

    await screen.findByText(message);
    underAddress(message);
    expect(screen.getByText(FIELD_SUMMARY)).toBeTruthy();
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByLabelText("Endereço"))
    );
    expect(server.saveProfile).not.toHaveBeenCalled();
    expect(server.setup).toHaveBeenCalledTimes(1);

    type("Endereço", "abc");
    expect(screen.queryByText(message)).toBeNull();
    expect(screen.queryByText(FIELD_SUMMARY)).toBeNull();
  });

  it("erro do servidor sobre o endereço: aparece sob o campo, o digitado fica e o foco vai ao campo", async () => {
    server.setup.mockResolvedValue(NO_PROFILE);
    server.saveProfile.mockRejectedValue(slugTakenError());
    render(<PublicCatalogPage />);
    await screen.findByRole("button", { name: "Criar perfil" });

    type("Nome público", "Loja da Ana");
    type("Endereço", "loja-ana");
    fireEvent.click(screen.getByRole("button", { name: "Criar perfil" }));

    const message = publicCatalogErrorMessage(slugTakenError(), "profile");
    await screen.findByText(message);
    underAddress(message);
    expect(screen.getByText(FIELD_SUMMARY)).toBeTruthy();
    await waitFor(() => expect(server.setup).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByLabelText("Endereço"))
    );
    expect(fieldValue("Nome público")).toBe("Loja da Ana");
    expect(fieldValue("Endereço")).toBe("loja-ana");
    expect(server.saveProfile).toHaveBeenCalledTimes(1);
  });

  it("sem conexão o botão e o envio do formulário não chegam ao servidor", async () => {
    server.setup.mockResolvedValue(
      setupWith({ description: null, version: 2 })
    );
    server.connection.online = false;
    render(<PublicCatalogPage />);
    const save = await screen.findByRole("button", {
      name: "Salvar alterações",
    });
    type(DESCRIPTION, "Roupas");
    fireEvent.click(save);
    const form = save.closest("form");
    expect(form).not.toBeNull();
    fireEvent.submit(form as HTMLFormElement);
    expect(save.getAttribute("aria-disabled")).toBe("true");
    expect(server.saveProfile).not.toHaveBeenCalled();
  });

  it("conexão cortada na resposta com o Worker de pé: o aviso diz que o resultado é desconhecido, a loja é lida de novo e nada é reenviado", async () => {
    server.setup.mockResolvedValue(
      setupWith({ description: null, version: 2 })
    );
    server.saveProfile.mockRejectedValue(new TypeError("Failed to fetch"));
    render(<PublicCatalogPage />);
    await screen.findByRole("button", { name: "Salvar alterações" });
    type(DESCRIPTION, "Roupas");
    fireEvent.click(screen.getByRole("button", { name: "Salvar alterações" }));

    await screen.findByText(CHANGE_OUTCOME_UNKNOWN);
    await waitFor(() => expect(server.setup).toHaveBeenCalledTimes(2));
    expect(screen.getByText(CHANGE_OUTCOME_UNKNOWN)).toBeTruthy();
    expect(fieldValue(DESCRIPTION)).toBe("Roupas");
    expect(server.saveProfile).toHaveBeenCalledTimes(1);
  });

  it("conexão cortada e Worker sem resposta: o aviso fica, a loja não é lida de novo e o digitado fica", async () => {
    server.setup.mockResolvedValue(
      setupWith({ description: null, version: 2 })
    );
    server.saveProfile.mockRejectedValue(new TypeError("Failed to fetch"));
    server.connection.answers = false;
    render(<PublicCatalogPage />);
    await screen.findByRole("button", { name: "Salvar alterações" });
    type(DESCRIPTION, "Roupas");
    fireEvent.click(screen.getByRole("button", { name: "Salvar alterações" }));

    await screen.findByText(CHANGE_OUTCOME_UNKNOWN);
    expect(fieldValue(DESCRIPTION)).toBe("Roupas");
    expect(server.setup).toHaveBeenCalledTimes(1);
    expect(server.saveProfile).toHaveBeenCalledTimes(1);
  });
});

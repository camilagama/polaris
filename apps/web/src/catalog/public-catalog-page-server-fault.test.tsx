// @vitest-environment happy-dom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CHANGE_FAULT_UNKNOWN } from "../lib/rpc-error";

const server = vi.hoisted(() => ({
  list: vi.fn(),
  saveProfile: vi.fn(),
  setup: vi.fn(),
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

const DESCRIPTION = /^Descrição/;

const SETUP = {
  enabled: true,
  profile: {
    description: null,
    instagram: null,
    publicName: "Loja",
    published: false,
    slug: "loja",
    version: 2,
    whatsapp: null,
  },
  publicOrigin: "https://catalogo.example",
  publishedProductIds: [],
};

describe("salvar o perfil do catálogo público com erro 500", () => {
  beforeEach(() => {
    server.list.mockReset();
    server.saveProfile.mockReset();
    server.setup.mockReset();
    server.list.mockResolvedValue({ products: [] });
    server.setup.mockResolvedValue(SETUP);
    server.saveProfile.mockRejectedValue(
      Object.assign(new Error("x"), {
        code: "INTERNAL_SERVER_ERROR",
        status: 500,
      })
    );
  });
  afterEach(cleanup);

  it("diz que pode ter sido salvo, relê o catálogo uma vez, guarda o digitado e não reenvia", async () => {
    render(<PublicCatalogPage />);
    await screen.findByRole("button", { name: "Salvar alterações" });
    fireEvent.change(screen.getByLabelText(DESCRIPTION), {
      target: { value: "Roupas" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Salvar alterações" }));

    await screen.findByText(CHANGE_FAULT_UNKNOWN);
    await waitFor(() => expect(server.setup).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(
        (
          screen.getByRole("button", {
            name: "Salvar alterações",
          }) as HTMLButtonElement
        ).disabled
      ).toBe(false)
    );
    expect(screen.getByText(CHANGE_FAULT_UNKNOWN)).toBeTruthy();
    expect((screen.getByLabelText(DESCRIPTION) as HTMLInputElement).value).toBe(
      "Roupas"
    );
    expect(server.saveProfile).toHaveBeenCalledTimes(1);
    expect(server.setup).toHaveBeenCalledTimes(2);
    expect(server.list).toHaveBeenCalledTimes(2);
  });
});

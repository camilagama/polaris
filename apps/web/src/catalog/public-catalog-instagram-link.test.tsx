// @vitest-environment happy-dom
import { normalizePublicProfile } from "@polaris/domain/catalog/public-catalog";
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
  saveProfile: vi.fn(),
  setup: vi.fn(),
}));

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionReturn: () => true,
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

interface Profile {
  description: string | null;
  instagram: string | null;
  publicName: string;
  published: boolean;
  slug: string;
  version: number;
  whatsapp: string | null;
}

const START: Profile = {
  description: null,
  instagram: "antiga",
  publicName: "Minha Loja",
  published: false,
  slug: "minha-loja",
  version: 1,
  whatsapp: null,
};

const LINK = "https://www.instagram.com/MinhaLoja?igsh=abc123";
const REFUSAL =
  "Use só o nome do Instagram (letras minúsculas, números, ponto e sublinhado, até 30 caracteres), sem o @.";
const SWITCH_WAITS_SAVE =
  "Salve o perfil antes de ligar ou desligar o catálogo.";

let saved: Profile = START;

// the label of an optional field also holds its "Opcional" mark
const instagramField = () =>
  screen.getByLabelText((text) =>
    text.startsWith("Instagram")
  ) as HTMLInputElement;
const paste = (value: string) =>
  fireEvent.change(instagramField(), { target: { value } });
const button = (name: string) => screen.getByRole("button", { name });
const save = () => fireEvent.click(button("Salvar alterações"));
const isOff = (name: string) =>
  button(name).getAttribute("aria-disabled") === "true";

async function openPage() {
  render(<PublicCatalogPage />);
  await waitFor(() => expect(instagramField()).toBeTruthy());
}

describe("o link do Instagram colado no Catálogo público", () => {
  beforeEach(() => {
    saved = START;
    for (const mock of Object.values(server)) {
      mock.mockReset();
    }
    server.list.mockResolvedValue({ products: [] });
    server.setup.mockImplementation(() =>
      Promise.resolve({
        enabled: true,
        profile: saved,
        publicOrigin: "https://catalogo.example",
        publishedProductIds: [],
      })
    );
    server.saveProfile.mockImplementation(
      ({ expectedVersion, organizationId: _organizationId, ...data }) => {
        saved = {
          ...normalizePublicProfile(data),
          published: saved.published,
          version: expectedVersion + 1,
        };
        return Promise.resolve({});
      }
    );
  });
  afterEach(cleanup);

  it("depois de salvar, o campo mostra só o nome e nada fica por salvar", async () => {
    await openPage();
    paste(LINK);

    save();

    await waitFor(() => expect(instagramField().value).toBe("minhaloja"));
    expect(saved.instagram).toBe("minhaloja");
    await waitFor(() => expect(isOff("Salvar alterações")).toBe(true));
    expect(screen.getByText("Nada mudou para salvar.")).toBeTruthy();
    expect(screen.queryByText(SWITCH_WAITS_SAVE)).toBeNull();
    expect(isOff("Ligar catálogo")).toBe(false);
  });

  it("o link do perfil que já está salvo não conta como mudança", async () => {
    await openPage();
    paste("instagram.com/antiga/");

    expect(isOff("Salvar alterações")).toBe(true);
    expect(screen.queryByText(SWITCH_WAITS_SAVE)).toBeNull();
  });

  it.each(["instagram.com/", "instagram.com/p/Cabc", "facebook.com/minhaloja"])(
    "%j é recusado sob o campo e não apaga o salvo",
    async (text) => {
      await openPage();
      paste(text);

      save();

      const message = await screen.findByText(REFUSAL);
      const field = instagramField();
      const describedBy = field.getAttribute("aria-describedby") ?? "";
      expect(field.getAttribute("aria-invalid")).toBe("true");
      expect(
        describedBy
          .split(" ")
          .some((id) => document.getElementById(id)?.contains(message))
      ).toBe(true);
      expect(field.value).toBe(text);
      // nothing sent: what is saved stays as it was
      expect(server.saveProfile).not.toHaveBeenCalled();
    }
  );
});

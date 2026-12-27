// @vitest-environment happy-dom
import {
  act,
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
  setPublished: vi.fn(),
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
      setPublished: server.setPublished,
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

const TYPED = "Canecas do mundo todo";
const LOAD_FAILED = /Não foi possível carregar/;

const START: Profile = {
  description: null,
  instagram: "loja",
  publicName: "Loja do Zé",
  published: false,
  slug: "loja",
  version: 2,
  whatsapp: "11912345678",
};

let saved: Profile | null = START;

/** What the server writes: the row moves one version. */
function write(changes: Partial<Profile>) {
  const before = saved ?? { ...START, version: 0 };
  saved = { ...before, ...changes, version: before.version + 1 };
}

const setupNow = () => ({
  enabled: true,
  profile: saved,
  publicOrigin: "https://catalogo.example",
  publishedProductIds: [],
});

// the label of an optional field also holds its "Opcional" mark
const field = (name: string) =>
  screen.getByLabelText((text) => text.startsWith(name)) as HTMLInputElement;
const type = (name: string, value: string) =>
  fireEvent.change(field(name), { target: { value } });
const button = (name: string) =>
  screen.getByRole("button", { name }) as HTMLButtonElement;
const press = (name: string) => fireEvent.click(button(name));
const isOff = (name: string) =>
  button(name).getAttribute("aria-disabled") === "true";

async function openPage() {
  render(<PublicCatalogPage />);
  await waitFor(() => expect(field("Nome público")).toBeTruthy());
}

/** An answer the test releases when it wants to. */
function held() {
  let release: () => void = () => undefined;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release: () => act(async () => release()) };
}

/** The next command stays in the air until released, then writes. */
function holdCommand(command: typeof server.saveProfile) {
  const answer = held();
  const write_ = command.getMockImplementation();
  command.mockImplementationOnce(async (input: unknown) => {
    await answer.promise;
    return write_?.(input);
  });
  return answer;
}

/** The next read of the profile stays in the air until released. */
function holdRead() {
  const answer = held();
  server.setup.mockImplementationOnce(async () => {
    await answer.promise;
    return setupNow();
  });
  return answer;
}

/** The read after a command landed: the buttons of the form and of the switch answer again. */
async function settled(reads: number) {
  await waitFor(() => expect(server.setup).toHaveBeenCalledTimes(reads));
  await act(() => Promise.resolve());
}

describe("o que se digita enquanto o catálogo salva", () => {
  beforeEach(() => {
    saved = START;
    for (const mock of Object.values(server)) {
      mock.mockReset();
    }
    server.list.mockResolvedValue({ products: [] });
    server.setup.mockImplementation(() => Promise.resolve(setupNow()));
    server.setPublished.mockImplementation(({ published }) => {
      write({ published });
      return Promise.resolve({});
    });
    // the server keeps only the digits of a WhatsApp, and the handle of an Instagram in lowercase
    server.saveProfile.mockImplementation(
      ({ expectedVersion, organizationId: _organizationId, ...data }) => {
        if (saved?.version !== expectedVersion) {
          return Promise.reject(
            Object.assign(new Error("conflict"), { code: "CONFLICT" })
          );
        }
        write({
          ...data,
          instagram: data.instagram?.replace("@", "").toLowerCase() ?? null,
          whatsapp: data.whatsapp?.replace(/\D/g, "") ?? null,
        });
        return Promise.resolve({});
      }
    );
  });
  afterEach(cleanup);

  it("digitado com o salvar no ar fica, e o segundo salvar o leva com a versão nova", async () => {
    await openPage();
    type("WhatsApp", "21 99876 5432");
    const answer = holdCommand(server.saveProfile);

    press("Salvar alterações");
    type("Descrição", TYPED);
    await answer.release();
    await settled(2);

    expect(field("Descrição").value).toBe(TYPED);
    expect(field("WhatsApp").value).toBe("(21) 99876-5432");
    expect(isOff("Salvar alterações")).toBe(false);
    press("Salvar alterações");
    await waitFor(() => expect(saved?.version).toBe(4));
    expect(server.saveProfile).toHaveBeenLastCalledWith(
      expect.objectContaining({ description: TYPED, expectedVersion: 3 })
    );
  });

  it("digitado depois da resposta e antes de a releitura chegar fica", async () => {
    await openPage();
    type("WhatsApp", "21 99876 5432");
    const read = holdRead();

    press("Salvar alterações");
    await waitFor(() => expect(server.setup).toHaveBeenCalledTimes(2));
    type("Descrição", TYPED);
    await read.release();
    await settled(2);

    expect(field("Descrição").value).toBe(TYPED);
    expect(field("WhatsApp").value).toBe("(21) 99876-5432");
    expect(isOff("Salvar alterações")).toBe(false);
    press("Salvar alterações");
    await waitFor(() => expect(saved?.version).toBe(4));
    expect(server.saveProfile).toHaveBeenLastCalledWith(
      expect.objectContaining({ description: TYPED, expectedVersion: 3 })
    );
  });

  it("digitado com o ligar no ar fica, e o interruptor pede o salvar antes", async () => {
    await openPage();
    const answer = holdCommand(server.setPublished);

    press("Ligar catálogo");
    type("Descrição", TYPED);
    await answer.release();
    await settled(2);

    expect(field("Descrição").value).toBe(TYPED);
    expect(isOff("Salvar alterações")).toBe(false);
    expect(isOff("Desligar catálogo")).toBe(true);
    press("Salvar alterações");
    await waitFor(() => expect(saved?.version).toBe(4));
    expect(server.saveProfile).toHaveBeenLastCalledWith(
      expect.objectContaining({ description: TYPED, expectedVersion: 3 })
    );
  });

  it("o mesmo valor escrito de outro jeito depois do toque é digitação e fica", async () => {
    await openPage();
    type("Descrição", TYPED);
    type("WhatsApp", "21 99876 5432");
    const read = holdRead();
    press("Salvar alterações");
    await waitFor(() => expect(server.setup).toHaveBeenCalledTimes(2));
    // for the server each of these is the value that was at the tap
    const retyped = [
      ["Nome público", "Loja do Zé "],
      ["Endereço", "Loja"],
      ["Descrição", `${TYPED} `],
      ["WhatsApp", "21998765432"],
      ["Instagram", "@Loja"],
    ] as const;
    for (const [name, value] of retyped) {
      type(name, value);
    }
    // another device moves every field before the read lands
    write({
      description: "Outra",
      instagram: "outra",
      publicName: "Zé Presentes",
      slug: "ze-presentes",
      whatsapp: "31987654321",
    });

    await read.release();
    await settled(2);

    for (const [name, value] of retyped) {
      expect(field(name).value).toBe(value);
    }
  });

  it("releitura perdida: a que vem depois também guarda o digitado, letra por letra", async () => {
    await openPage();
    type("Descrição", "Canecas");
    server.setup.mockRejectedValueOnce(new Error("boom"));
    press("Salvar alterações");
    await waitFor(() => expect(screen.queryByText(LOAD_FAILED)).not.toBeNull());
    type("Descrição", "Canecas ");
    write({ description: "Canecas e copos" });

    press("Tentar novamente");
    await settled(3);

    expect(field("Descrição").value).toBe("Canecas ");
  });

  it("releitura que chegou encerra a comparação letra por letra", async () => {
    await openPage();
    type("Descrição", TYPED);
    const answer = holdCommand(server.saveProfile);
    press("Salvar alterações");
    type("WhatsApp", "11 91234 5678");
    await answer.release();
    await settled(2);
    expect(field("WhatsApp").value).toBe("11 91234 5678");
    write({ whatsapp: "21998765432" });
    server.setPublished.mockRejectedValueOnce(
      Object.assign(new Error("conflict"), { code: "CONFLICT" })
    );

    press("Ligar catálogo");
    await settled(3);

    expect(field("WhatsApp").value).toBe("(21) 99876-5432");
  });

  describe("perfil novo", () => {
    beforeEach(() => {
      saved = null;
    });

    it("o nome mudado depois do toque fica e o Endereço mostra o gravado", async () => {
      await openPage();
      type("Nome público", "Zé Importados");
      const answer = holdCommand(server.saveProfile);

      press("Criar perfil");
      type("Nome público", "Zé Importados SP");
      expect(field("Endereço").value).toBe("ze-importados-sp");
      await answer.release();
      await settled(2);

      expect(field("Nome público").value).toBe("Zé Importados SP");
      expect(field("Endereço").value).toBe("ze-importados");
      expect(isOff("Salvar alterações")).toBe(false);
    });

    it("o Endereço digitado depois do toque fica", async () => {
      await openPage();
      type("Nome público", "Zé Importados");
      const answer = holdCommand(server.saveProfile);

      press("Criar perfil");
      type("Endereço", "ze-sp");
      await answer.release();
      await settled(2);

      expect(field("Endereço").value).toBe("ze-sp");
      expect(isOff("Salvar alterações")).toBe(false);
    });
  });
});

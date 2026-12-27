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
  publishProducts: vi.fn(),
  saveProfile: vi.fn(),
  setPublished: vi.fn(),
  setup: vi.fn(),
}));

const connection = vi.hoisted(() => ({
  onReturn: (() => undefined) as () => void,
  workerAnswers: true,
}));

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionReturn: (onReturn: () => void) => {
    connection.onReturn = onReturn;
    return true;
  },
  workerAnswers: () => Promise.resolve(connection.workerAnswers),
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

const MUG = "7f3a9c1e-2b4d-4e6f-8a1b-3c5d7e9f0a12";
const OLD_NUMBER = "(11) 91234-5678";
const NEW_NUMBER = "(21) 99876-5432";
const NOTHING_CHANGED = "Nada mudou para salvar.";
const CONFLICT_TEXT =
  "O perfil mudou em outro lugar. O que você digitou foi mantido; confira e salve de novo.";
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

/** What the other device writes: the row moves one version. */
function otherDeviceSaves(changes: Partial<Profile>) {
  const before = saved ?? { ...START, version: 0 };
  saved = { ...before, ...changes, version: before.version + 1 };
}

// the label of an optional field also holds its "Opcional" mark
const field = (name: string) =>
  screen.getByLabelText((text) => text.startsWith(name)) as HTMLInputElement;
const type = (name: string, value: string) =>
  fireEvent.change(field(name), { target: { value } });
const mug = () =>
  screen.getByRole("switch", { name: "Mostrar Caneca no catálogo" });
const bodyText = () => document.body.textContent ?? "";
const save = (name = "Salvar alterações") =>
  fireEvent.click(screen.getByRole("button", { name }));

async function openPage() {
  render(<PublicCatalogPage />);
  await waitFor(() => expect(mug()).toBeTruthy());
}

/** A page read beyond the ones before, and the switches enabled again: the read landed. */
async function readLanded(times: number) {
  await waitFor(() => expect(server.setup).toHaveBeenCalledTimes(times));
  await waitFor(() => expect(mug().getAttribute("aria-disabled")).toBeNull());
}

async function failedRead() {
  await waitFor(() => expect(screen.queryByText(LOAD_FAILED)).not.toBeNull());
}

function retry() {
  fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
}

describe("o perfil do catálogo depois de uma releitura", () => {
  beforeEach(() => {
    saved = START;
    connection.onReturn = () => undefined;
    connection.workerAnswers = true;
    for (const mock of Object.values(server)) {
      mock.mockReset();
    }
    server.list.mockResolvedValue({ products: [{ id: MUG, name: "Caneca" }] });
    server.publishProducts.mockResolvedValue({});
    server.setup.mockImplementation(() =>
      Promise.resolve({
        enabled: true,
        profile: saved,
        publicOrigin: "https://catalogo.example",
        publishedProductIds: [],
      })
    );
    server.setPublished.mockImplementation(({ published }) => {
      otherDeviceSaves({ published });
      return Promise.resolve({});
    });
    server.saveProfile.mockImplementation(
      ({ expectedVersion, organizationId: _organizationId, ...data }) => {
        if (saved?.version !== expectedVersion) {
          return Promise.reject(
            Object.assign(new Error("conflict"), {
              code: "CONFLICT",
              data: { reason: "public_catalog_version_conflict" },
              status: 409,
            })
          );
        }
        otherDeviceSaves(data);
        return Promise.resolve({});
      }
    );
  });
  afterEach(cleanup);

  it("nada digitado: o campo mostra o número novo e não há o que salvar", async () => {
    await openPage();
    expect(field("WhatsApp").value).toBe(OLD_NUMBER);
    otherDeviceSaves({ whatsapp: "21998765432" });

    fireEvent.click(mug());
    await readLanded(2);

    expect(field("WhatsApp").value).toBe(NEW_NUMBER);
    expect(bodyText()).toContain(NOTHING_CHANGED);
  });

  it("a descrição digitada fica e o salvar leva o número novo", async () => {
    await openPage();
    type("Descrição", "Canecas do mundo todo");
    otherDeviceSaves({ whatsapp: "21998765432" });

    fireEvent.click(mug());
    await readLanded(2);
    expect(field("Descrição").value).toBe("Canecas do mundo todo");
    save();

    await waitFor(() => expect(server.saveProfile).toHaveBeenCalledTimes(1));
    expect(server.saveProfile).toHaveBeenCalledWith({
      description: "Canecas do mundo todo",
      expectedVersion: 3,
      instagram: "loja",
      organizationId: "org-a",
      publicName: "Loja do Zé",
      slug: "loja",
      whatsapp: NEW_NUMBER,
    });
  });

  it("conflito no salvar: o segundo salvar não desfaz o outro aparelho", async () => {
    await openPage();
    type("Descrição", "Canecas do mundo todo");
    otherDeviceSaves({ description: "Outra", whatsapp: "21998765432" });

    save();
    await readLanded(2);
    expect(bodyText()).toContain(CONFLICT_TEXT);
    expect(field("WhatsApp").value).toBe(NEW_NUMBER);
    expect(field("Descrição").value).toBe("Canecas do mundo todo");
    save();

    await waitFor(() => expect(saved?.version).toBe(4));
    expect(server.saveProfile).toHaveBeenLastCalledWith(
      expect.objectContaining({ expectedVersion: 3, whatsapp: NEW_NUMBER })
    );
    expect(saved?.description).toBe("Canecas do mundo todo");
  });

  it("o mesmo número e o mesmo Instagram com outras marcas não contam como mexidos", async () => {
    await openPage();
    type("WhatsApp", "11 91234 5678");
    type("Instagram", "@Loja");
    otherDeviceSaves({ instagram: "loja.nova", whatsapp: "21998765432" });

    fireEvent.click(mug());
    await readLanded(2);

    expect(field("WhatsApp").value).toBe(NEW_NUMBER);
    expect(field("Instagram").value).toBe("loja.nova");
  });

  it("nome e endereço não mexidos seguem o servidor; o endereço digitado fica", async () => {
    await openPage();
    otherDeviceSaves({ publicName: "Zé Importados", slug: "ze-importados" });
    fireEvent.click(mug());
    await readLanded(2);
    expect(field("Nome público").value).toBe("Zé Importados");
    expect(field("Endereço").value).toBe("ze-importados");
    type("Endereço", "ze-sp");
    otherDeviceSaves({ publicName: "Zé Presentes", slug: "ze-presentes" });

    fireEvent.click(mug());
    await readLanded(3);

    expect(field("Nome público").value).toBe("Zé Presentes");
    expect(field("Endereço").value).toBe("ze-sp");
  });

  it("cada releitura compara com a anterior, não com a primeira", async () => {
    await openPage();
    otherDeviceSaves({ whatsapp: "21998765432" });
    fireEvent.click(mug());
    await readLanded(2);
    otherDeviceSaves({ whatsapp: "31987654321" });

    fireEvent.click(mug());
    await readLanded(3);

    expect(field("WhatsApp").value).toBe("(31) 98765-4321");
  });

  it("releitura que falhou não mexe no formulário e tentar novamente guarda o digitado", async () => {
    await openPage();
    type("Descrição", "Canecas do mundo todo");
    otherDeviceSaves({ whatsapp: "21998765432" });
    server.setup.mockRejectedValueOnce(new Error("boom"));

    fireEvent.click(mug());
    await failedRead();
    expect(field("WhatsApp").value).toBe(OLD_NUMBER);
    retry();
    await readLanded(3);

    expect(field("Descrição").value).toBe("Canecas do mundo todo");
    expect(field("WhatsApp").value).toBe(NEW_NUMBER);
  });

  it("depois de uma releitura que falhou, o salvar leva a versão de antes e é recusado", async () => {
    await openPage();
    type("Descrição", "Canecas do mundo todo");
    otherDeviceSaves({ whatsapp: "21998765432" });
    server.setup.mockRejectedValueOnce(new Error("boom"));
    fireEvent.click(mug());
    await failedRead();

    save();
    await readLanded(3);

    expect(server.saveProfile).toHaveBeenCalledWith(
      expect.objectContaining({ expectedVersion: 2, whatsapp: OLD_NUMBER })
    );
    expect(saved?.whatsapp).toBe("21998765432");
    expect(field("WhatsApp").value).toBe(NEW_NUMBER);
  });

  it("releitura ultrapassada por outra não muda nem campo nem ponto de partida", async () => {
    await openPage();
    let answerOvertaken: (value: unknown) => void = () => undefined;
    const overtaken = new Promise<unknown>((resolve) => {
      answerOvertaken = resolve;
    });
    server.setup.mockReturnValueOnce(overtaken);
    fireEvent.click(mug());
    await waitFor(() => expect(server.setup).toHaveBeenCalledTimes(2));
    otherDeviceSaves({ whatsapp: "21998765432" });
    type("Descrição", "Canecas do mundo todo");
    save();
    await readLanded(3);

    await act(async () => {
      answerOvertaken({
        enabled: true,
        profile: { ...START, whatsapp: "31987654321" },
        publicOrigin: null,
        publishedProductIds: [],
      });
      await overtaken;
    });

    expect(field("WhatsApp").value).toBe(NEW_NUMBER);
    otherDeviceSaves({ whatsapp: "41987654321" });
    fireEvent.click(mug());
    await readLanded(4);
    expect(field("WhatsApp").value).toBe("(41) 98765-4321");
  });

  it("salvo com a releitura perdida: o que foi salvo não conta mais como digitado", async () => {
    await openPage();
    type("Descrição", "Canecas do mundo todo");
    server.setup.mockRejectedValueOnce(new Error("boom"));
    save();
    await failedRead();
    otherDeviceSaves({ description: "Canecas e copos" });

    retry();
    await readLanded(3);

    expect(field("Descrição").value).toBe("Canecas e copos");
    expect(bodyText()).toContain(NOTHING_CHANGED);
  });

  it("a volta da conexão segue a mesma regra", async () => {
    await openPage();
    type("Descrição", "Canecas do mundo todo");
    otherDeviceSaves({ whatsapp: "21998765432" });
    connection.workerAnswers = false;
    server.publishProducts.mockRejectedValueOnce(
      new TypeError("Failed to fetch")
    );
    fireEvent.click(mug());
    await waitFor(() =>
      expect(bodyText()).toContain("Não sabemos se a alteração foi salva")
    );
    expect(field("WhatsApp").value).toBe(OLD_NUMBER);

    await act(() => Promise.resolve(connection.onReturn()));
    await readLanded(2);

    expect(field("Descrição").value).toBe("Canecas do mundo todo");
    expect(field("WhatsApp").value).toBe(NEW_NUMBER);
  });

  it("ligar o catálogo mostra o que o servidor guardou", async () => {
    await openPage();
    type("WhatsApp", "11 91234 5678");

    fireEvent.click(screen.getByRole("button", { name: "Ligar catálogo" }));
    await readLanded(2);

    expect(field("WhatsApp").value).toBe(OLD_NUMBER);
  });

  // the switch is off while something is typed, so a field is only typed once the command is on its way
  it("interruptor recusado: o digitado durante o envio fica e o resto mostra o servidor", async () => {
    let refuse: (error: unknown) => void = () => undefined;
    server.setPublished.mockReturnValueOnce(
      new Promise((_resolve, reject) => {
        refuse = reject;
      })
    );
    await openPage();
    fireEvent.click(screen.getByRole("button", { name: "Ligar catálogo" }));
    await waitFor(() => expect(server.setPublished).toHaveBeenCalledTimes(1));
    type("Descrição", "Canecas do mundo todo");
    otherDeviceSaves({ whatsapp: "21998765432" });

    await act(async () => {
      refuse(Object.assign(new Error("recusado"), { code: "CONFLICT" }));
      await Promise.resolve();
    });
    await readLanded(2);

    expect(field("Descrição").value).toBe("Canecas do mundo todo");
    expect(field("WhatsApp").value).toBe(NEW_NUMBER);
  });

  describe("o perfil que apareceu em outro aparelho", () => {
    beforeEach(() => {
      saved = null;
    });

    it("o endereço que saiu do nome dá lugar ao do servidor e para de seguir o nome", async () => {
      await openPage();
      type("Nome público", "Zé Importados");
      expect(field("Endereço").value).toBe("ze-importados");
      otherDeviceSaves({});

      fireEvent.click(mug());
      await readLanded(2);

      expect(field("Nome público").value).toBe("Zé Importados");
      expect(field("Endereço").value).toBe("loja");
      type("Nome público", "Zé Importados SP");
      expect(field("Endereço").value).toBe("loja");
    });

    it("perfil criado com a releitura perdida: a próxima leitura mostra o que o servidor tem", async () => {
      await openPage();
      type("Nome público", "Zé Importados");
      server.setup.mockRejectedValueOnce(new Error("boom"));
      save("Criar perfil");
      await failedRead();
      expect(saved?.slug).toBe("ze-importados");
      otherDeviceSaves({ publicName: "Zé Presentes", slug: "ze-presentes" });

      retry();
      await readLanded(3);

      expect(field("Nome público").value).toBe("Zé Presentes");
      expect(field("Endereço").value).toBe("ze-presentes");
    });

    it("o endereço digitado à mão fica", async () => {
      await openPage();
      type("Nome público", "Zé Importados");
      type("Endereço", "ze-sp");
      otherDeviceSaves({});

      fireEvent.click(mug());
      await readLanded(2);

      expect(field("Endereço").value).toBe("ze-sp");
    });

    it("sem perfil no servidor, o nome e o endereço que o segue ficam", async () => {
      await openPage();
      type("Nome público", "Zé Importados");

      fireEvent.click(mug());
      await readLanded(2);

      expect(field("Nome público").value).toBe("Zé Importados");
      expect(field("Endereço").value).toBe("ze-importados");
      type("Nome público", "Zé");
      expect(field("Endereço").value).toBe("ze");
    });
  });
});

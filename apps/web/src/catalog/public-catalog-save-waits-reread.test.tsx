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

// the label of an optional field also holds its "Opcional" mark
const field = (name: string) =>
  screen.getByLabelText((text) => text.startsWith(name)) as HTMLInputElement;
const type = (name: string, value: string) =>
  fireEvent.change(field(name), { target: { value } });
const button = (name: string) =>
  screen.getByRole("button", { name }) as HTMLButtonElement;
const saveButton = () => button("Salvar alterações");
/** Enter in a field submits the form even with the button off. */
const pressEnter = () =>
  fireEvent.submit(field("Nome público").closest("form") as HTMLFormElement);

/** An answer the test releases, or refuses, when it wants to. */
function held<Value>(value: Value) {
  let resolve: (answer: Value) => void = () => undefined;
  let reject: (cause: Error) => void = () => undefined;
  const promise = new Promise<Value>((onAnswer, onFailure) => {
    resolve = onAnswer;
    reject = onFailure;
  });
  return {
    fail: () => act(async () => reject(new Error("boom"))),
    promise,
    release: () => act(async () => resolve(value)),
  };
}

function holdRead() {
  const read = held(SETUP);
  server.setup.mockImplementationOnce(() => read.promise);
  return read;
}

async function openPage() {
  render(<PublicCatalogPage />);
  await waitFor(() => expect(field("Nome público")).toBeTruthy());
}

/** The command answered and the read after it is still in the air. */
async function commandAnswered(press: () => void) {
  const read = holdRead();
  press();
  await waitFor(() => expect(server.setup).toHaveBeenCalledTimes(2));
  return read;
}

describe("o salvar do perfil do catálogo depois de um comando", () => {
  beforeEach(() => {
    for (const mock of Object.values(server)) {
      mock.mockReset();
    }
    server.list.mockResolvedValue({ products: [] });
    server.setup.mockResolvedValue(SETUP);
    server.saveProfile.mockResolvedValue({});
    server.setPublished.mockResolvedValue({});
  });
  afterEach(cleanup);

  it("fica desligado até a releitura, e Enter não envia", async () => {
    await openPage();
    type("Nome público", "Loja nova");
    const read = await commandAnswered(() => fireEvent.click(saveButton()));

    expect(saveButton().disabled).toBe(true);
    pressEnter();
    fireEvent.click(saveButton());
    expect(server.saveProfile).toHaveBeenCalledTimes(1);
    expect(field("Nome público").disabled).toBe(false);

    await read.release();
    await waitFor(() => expect(saveButton().disabled).toBe(false));
    // the server of this test keeps the old profile: there is something to save only after typing again
    type("Nome público", "Loja outra");
    pressEnter();
    await waitFor(() => expect(server.saveProfile).toHaveBeenCalledTimes(2));
  });

  it("diz Salvando… só enquanto o comando está no ar", async () => {
    await openPage();
    type("Nome público", "Loja nova");
    const command = held({});
    server.saveProfile.mockImplementationOnce(() => command.promise);
    const read = holdRead();

    fireEvent.click(saveButton());
    expect(button("Salvando…").disabled).toBe(true);
    await command.release();
    await waitFor(() => expect(server.setup).toHaveBeenCalledTimes(2));

    expect(screen.queryByRole("button", { name: "Salvando…" })).toBeNull();
    expect(saveButton().disabled).toBe(true);
    await read.release();
  });

  it("fica desligado também na releitura depois de ligar o catálogo", async () => {
    await openPage();
    const read = await commandAnswered(() =>
      fireEvent.click(button("Ligar catálogo"))
    );
    type("Nome público", "Loja nova");

    expect(saveButton().disabled).toBe(true);
    pressEnter();
    expect(server.saveProfile).not.toHaveBeenCalled();
    await read.release();
    await waitFor(() => expect(saveButton().disabled).toBe(false));
  });

  it("releitura que falha solta o botão", async () => {
    await openPage();
    type("Nome público", "Loja nova");
    const read = await commandAnswered(() => fireEvent.click(saveButton()));
    expect(saveButton().disabled).toBe(true);

    await read.fail();

    await waitFor(() => expect(saveButton().disabled).toBe(false));
    pressEnter();
    await waitFor(() => expect(server.saveProfile).toHaveBeenCalledTimes(2));
  });

  it("releitura do Tentar novamente desliga o botão sem dizer Salvando…", async () => {
    await openPage();
    type("Nome público", "Loja nova");
    server.setup.mockRejectedValueOnce(new Error("boom"));
    fireEvent.click(saveButton());
    await screen.findByRole("button", { name: "Tentar novamente" });
    const read = holdRead();

    fireEvent.click(button("Tentar novamente"));
    await waitFor(() => expect(server.setup).toHaveBeenCalledTimes(3));

    expect(screen.queryByRole("button", { name: "Salvando…" })).toBeNull();
    expect(saveButton().disabled).toBe(true);
    pressEnter();
    expect(server.saveProfile).toHaveBeenCalledTimes(1);
    await read.release();
    await waitFor(() => expect(saveButton().disabled).toBe(false));
  });
});

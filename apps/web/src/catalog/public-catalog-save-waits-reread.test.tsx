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

const MUG = "7f3a9c1e-2b4d-4e6f-8a1b-3c5d7e9f0a12";

// the label of an optional field also holds its "Opcional" mark
const field = (name: string) =>
  screen.getByLabelText((text) => text.startsWith(name)) as HTMLInputElement;
const type = (name: string, value: string) =>
  fireEvent.change(field(name), { target: { value } });
const button = (name: string) =>
  screen.getByRole("button", { name }) as HTMLButtonElement;
const saveButton = () => button("Salvar alterações");
/** Off either way: really disabled, or `aria-disabled` and still able to hold the focus. */
const saveOff = () =>
  saveButton().disabled ||
  saveButton().getAttribute("aria-disabled") === "true";
/** Enter in a field still submits the form with the button off by `aria-disabled`. */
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

describe("o salvar do perfil do catálogo enquanto a tela relê", () => {
  beforeEach(() => {
    for (const mock of Object.values(server)) {
      mock.mockReset();
    }
    connection.onReturn = () => undefined;
    connection.workerAnswers = true;
    server.list.mockResolvedValue({ products: [{ id: MUG, name: "Caneca" }] });
    server.publishProducts.mockResolvedValue({ published: 1 });
    server.setup.mockResolvedValue(SETUP);
    server.saveProfile.mockResolvedValue({});
    server.setPublished.mockResolvedValue({});
  });
  afterEach(cleanup);

  it("fica desligado até a releitura, e Enter não envia", async () => {
    await openPage();
    type("Nome público", "Loja nova");
    const read = await commandAnswered(() => fireEvent.click(saveButton()));

    expect(saveOff()).toBe(true);
    pressEnter();
    fireEvent.click(saveButton());
    expect(server.saveProfile).toHaveBeenCalledTimes(1);
    expect(field("Nome público").disabled).toBe(false);

    await read.release();
    // the server of this test keeps the old profile: there is something to save only after typing again
    type("Nome público", "Loja outra");
    await waitFor(() => expect(saveOff()).toBe(false));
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
    expect(saveOff()).toBe(true);
    await read.release();
  });

  it("fica desligado também na releitura depois de ligar o catálogo", async () => {
    await openPage();
    const read = await commandAnswered(() =>
      fireEvent.click(button("Ligar catálogo"))
    );
    type("Nome público", "Loja nova");

    expect(saveOff()).toBe(true);
    pressEnter();
    expect(server.saveProfile).not.toHaveBeenCalled();
    await read.release();
    await waitFor(() => expect(saveOff()).toBe(false));
  });

  it("releitura que falha solta o botão", async () => {
    await openPage();
    type("Nome público", "Loja nova");
    const read = await commandAnswered(() => fireEvent.click(saveButton()));
    expect(saveOff()).toBe(true);

    await read.fail();

    await waitFor(() => expect(saveOff()).toBe(false));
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
    expect(saveOff()).toBe(true);
    pressEnter();
    expect(server.saveProfile).toHaveBeenCalledTimes(1);
    await read.release();
    type("Nome público", "Loja outra");
    await waitFor(() => expect(saveOff()).toBe(false));
  });

  it("depois de um comando de produtos segue ligado, e o salvar chega ao servidor", async () => {
    await openPage();
    type("Nome público", "Loja nova");
    const read = await commandAnswered(() =>
      fireEvent.click(button("Mostrar todos"))
    );

    // the switches still wait for the read; the profile does not, its version did not move
    expect(button("Mostrar todos").disabled).toBe(true);
    expect(saveOff()).toBe(false);
    fireEvent.click(saveButton());

    await waitFor(() => expect(server.saveProfile).toHaveBeenCalledTimes(1));
    expect(server.saveProfile).toHaveBeenCalledWith(
      expect.objectContaining({ expectedVersion: 2, publicName: "Loja nova" })
    );
    await read.release();
  });

  it("salvar durante a releitura de produtos volta a esperar a releitura do salvar", async () => {
    await openPage();
    type("Nome público", "Loja nova");
    const productsRead = await commandAnswered(() =>
      fireEvent.click(button("Mostrar todos"))
    );
    const saveRead = holdRead();

    fireEvent.click(saveButton());
    await waitFor(() => expect(server.setup).toHaveBeenCalledTimes(3));

    expect(saveOff()).toBe(true);
    pressEnter();
    expect(server.saveProfile).toHaveBeenCalledTimes(1);
    await productsRead.release();
    await saveRead.release();
  });

  it("depois de um comando de produtos, o Tentar novamente desliga o botão", async () => {
    await openPage();
    type("Nome público", "Loja nova");
    server.setup.mockRejectedValueOnce(new Error("boom"));
    fireEvent.click(button("Mostrar todos"));
    await screen.findByRole("button", { name: "Tentar novamente" });
    const read = holdRead();

    fireEvent.click(button("Tentar novamente"));
    await waitFor(() => expect(server.setup).toHaveBeenCalledTimes(3));

    expect(saveOff()).toBe(true);
    pressEnter();
    expect(server.saveProfile).not.toHaveBeenCalled();
    await read.release();
    await waitFor(() => expect(saveOff()).toBe(false));
  });

  const cutCommands = [
    { command: "salvar o perfil", press: "Salvar alterações" },
    { command: "mostrar os produtos", press: "Mostrar todos" },
  ];
  it.each(cutCommands)(
    "na volta da conexão, depois de $command cortado, o botão com o foco o mantém e não envia",
    async ({ press }) => {
      await openPage();
      type("Nome público", "Loja nova");
      connection.workerAnswers = false;
      server.saveProfile.mockRejectedValueOnce(
        new TypeError("Failed to fetch")
      );
      server.publishProducts.mockRejectedValueOnce(
        new TypeError("Failed to fetch")
      );
      fireEvent.click(button(press));
      await waitFor(() => expect(saveOff()).toBe(false));
      const sent = server.saveProfile.mock.calls.length;
      saveButton().focus();
      const read = holdRead();

      act(() => connection.onReturn());
      await waitFor(() => expect(server.setup).toHaveBeenCalledTimes(2));

      // a browser drops the focus of a disabled button to the body (happy-dom does not), so it must not be one
      expect(saveButton().disabled).toBe(false);
      expect(saveButton().getAttribute("aria-disabled")).toBe("true");
      expect(document.activeElement).toBe(saveButton());
      fireEvent.click(saveButton());
      pressEnter();
      expect(server.saveProfile).toHaveBeenCalledTimes(sent);

      await read.release();
      await waitFor(() => expect(saveOff()).toBe(false));
      expect(document.activeElement).toBe(saveButton());
      pressEnter();
      await waitFor(() =>
        expect(server.saveProfile).toHaveBeenCalledTimes(sent + 1)
      );
    }
  );
});

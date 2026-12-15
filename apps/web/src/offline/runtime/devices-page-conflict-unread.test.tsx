// @vitest-environment happy-dom
import type { DeviceReadModel } from "@polaris/contracts";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  list: vi.fn(),
  revoke: vi.fn(),
}));

vi.mock("../../lib/orpc", () => ({
  orpcClient: { device: { list: api.list, revoke: api.revoke } },
}));
vi.mock("../../sign-in/sign-in-model", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../sign-in/sign-in-model")>()),
  loadAuthMethods: () => new Promise(() => undefined),
}));
vi.mock("./runtime-context", () => ({
  useOfflineRuntime: () => ({
    context: () => ({ deviceId: CURRENT.id }),
    getSnapshot: () => ({
      counts: { pending: 0, rejected: 0, sending: 0 },
    }),
  }),
  useRuntimeSnapshot: () => ({ online: true, phase: "ready", reason: null }),
}));
vi.mock("../../app-shell/screen-title", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../app-shell/screen-title")>()),
  useTabActive: () => true,
}));

const { DevicesPage } = await import("./devices-page");

const device = (id: string, label: string): DeviceReadModel => ({
  createdAt: "2026-10-01T12:00:00.000Z",
  id,
  label,
  lastSeenAt: "2026-10-13T10:00:00.000Z",
  revokedAt: null,
});

const CURRENT = device(
  "0199c2d0-0000-7000-8000-000000000001",
  "Este navegador"
);
const PHONE = device("0199c2d0-0000-7000-8000-000000000002", "Celular da Ana");
const TABLET = device("0199c2d0-0000-7000-8000-000000000003", "Tablet da Ana");

const FULL_TEXT =
  "Este aparelho já não existe ou já foi revogado. Atualizamos a lista.";
const SHORT_TEXT = "Este aparelho já não existe ou já foi revogado.";
const UPDATED_SENTENCE = "Atualizamos a lista";
const LOAD_ERROR =
  "Não foi possível carregar os aparelhos. Verifique a conexão e tente novamente.";
const REFUSED_TEXT =
  "Não foi possível revogar este aparelho. Nada foi alterado.";

const refusal = (code: string) => Object.assign(new Error(code), { code });

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, reject, resolve };
}

async function revoke(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(
    await screen.findByRole("button", { name: `Revogar o aparelho ${name}` })
  );
  await user.click(
    await screen.findByRole("button", { name: "Revogar aparelho" })
  );
}

beforeEach(() => {
  api.list.mockReset();
  api.revoke.mockReset();
});

afterEach(cleanup);

describe("o aparelho que já não existe ao revogar", () => {
  it("com a releitura que falhou, diz só que o aparelho já não existe e deixa o erro de carga", async () => {
    api.revoke.mockRejectedValue(refusal("NOT_FOUND"));
    api.list
      .mockResolvedValueOnce({ devices: [CURRENT, PHONE] })
      .mockRejectedValue(new Error("leitura falhou"));
    const user = userEvent.setup();
    render(<DevicesPage />);
    await revoke(user, "Celular da Ana");

    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByText(LOAD_ERROR)).toBeTruthy());
    expect(screen.getByText(SHORT_TEXT)).toBeTruthy();
    expect(document.body.textContent).not.toContain(UPDATED_SENTENCE);
    expect(
      screen.getByRole("button", { name: "Tentar novamente" })
    ).toBeTruthy();
  });

  it("com a releitura que concluiu, diz a frase completa", async () => {
    api.revoke.mockRejectedValue(refusal("NOT_FOUND"));
    api.list
      .mockResolvedValueOnce({ devices: [CURRENT, PHONE] })
      .mockResolvedValue({ devices: [CURRENT] });
    const user = userEvent.setup();
    render(<DevicesPage />);
    await revoke(user, "Celular da Ana");

    expect(await screen.findByText(FULL_TEXT)).toBeTruthy();
    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2));
    expect(screen.queryByText(LOAD_ERROR)).toBeNull();
    expect(screen.getByText(FULL_TEXT)).toBeTruthy();
  });

  it("enquanto a releitura corre, mantém a frase de hoje", async () => {
    api.revoke.mockRejectedValue(refusal("NOT_FOUND"));
    const second = deferred<{ devices: DeviceReadModel[] }>();
    api.list
      .mockResolvedValueOnce({ devices: [CURRENT, PHONE] })
      .mockReturnValueOnce(second.promise);
    const user = userEvent.setup();
    render(<DevicesPage />);
    await revoke(user, "Celular da Ana");

    expect(await screen.findByText(FULL_TEXT)).toBeTruthy();
    expect(screen.queryByText(LOAD_ERROR)).toBeNull();
    second.resolve({ devices: [CURRENT] });
    await waitFor(() =>
      expect(screen.queryByText("Celular da Ana")).toBeNull()
    );
    expect(screen.getByText(FULL_TEXT)).toBeTruthy();
  });

  it("a releitura ultrapassada por Tentar novamente passa a promessa à que vale", async () => {
    api.revoke.mockRejectedValue(refusal("NOT_FOUND"));
    const overtaken = deferred<{ devices: DeviceReadModel[] }>();
    api.list
      .mockResolvedValueOnce({ devices: [CURRENT, PHONE, TABLET] })
      .mockRejectedValueOnce(new Error("leitura falhou"))
      .mockReturnValueOnce(overtaken.promise)
      .mockRejectedValue(new Error("leitura falhou"));
    const user = userEvent.setup();
    render(<DevicesPage />);
    await revoke(user, "Celular da Ana");
    await waitFor(() => expect(screen.getByText(LOAD_ERROR)).toBeTruthy());
    await revoke(user, "Tablet da Ana");
    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(3));
    await user.click(
      await screen.findByRole("button", { name: "Tentar novamente" })
    );

    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(4));
    await waitFor(() => expect(screen.getByText(SHORT_TEXT)).toBeTruthy());
    expect(document.body.textContent).not.toContain(UPDATED_SENTENCE);
  });

  it("a releitura que falha depois de a pessoa começar outra revogação não muda a mensagem da nova", async () => {
    api.revoke
      .mockRejectedValueOnce(refusal("NOT_FOUND"))
      .mockRejectedValueOnce(refusal("BAD_REQUEST"));
    const first = deferred<{ devices: DeviceReadModel[] }>();
    api.list
      .mockResolvedValueOnce({ devices: [CURRENT, PHONE, TABLET] })
      .mockReturnValueOnce(first.promise)
      .mockResolvedValue({ devices: [CURRENT, TABLET] });
    const user = userEvent.setup();
    render(<DevicesPage />);
    await revoke(user, "Celular da Ana");
    expect(await screen.findByText(FULL_TEXT)).toBeTruthy();

    await revoke(user, "Tablet da Ana");
    expect(await screen.findByText(REFUSED_TEXT)).toBeTruthy();
    first.reject(new Error("leitura falhou"));

    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(3));
    expect(screen.getByText(REFUSED_TEXT)).toBeTruthy();
    expect(document.body.textContent).not.toContain(SHORT_TEXT);
  });

  it("a releitura que falha com a mensagem já trocada por outra não a troca", async () => {
    api.revoke.mockRejectedValueOnce(refusal("NOT_FOUND"));
    const first = deferred<{ devices: DeviceReadModel[] }>();
    api.list
      .mockResolvedValueOnce({ devices: [CURRENT, PHONE] })
      .mockReturnValueOnce(first.promise);
    const user = userEvent.setup();
    render(<DevicesPage />);
    await revoke(user, "Celular da Ana");
    expect(await screen.findByText(FULL_TEXT)).toBeTruthy();

    await user.click(
      screen.getByRole("button", { name: "Revogar o aparelho Celular da Ana" })
    );
    first.reject(new Error("leitura falhou"));

    await waitFor(() => expect(screen.getByText(LOAD_ERROR)).toBeTruthy());
    expect(document.body.textContent).not.toContain(UPDATED_SENTENCE);
    expect(document.body.textContent).not.toContain(SHORT_TEXT);
  });
});

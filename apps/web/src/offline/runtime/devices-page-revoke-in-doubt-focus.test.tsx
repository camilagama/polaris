// @vitest-environment happy-dom
import { ORPCError } from "@orpc/client";
import type { DeviceReadModel } from "@polaris/contracts";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  list: vi.fn(),
  revoke: vi.fn(),
}));

vi.mock("../../lib/orpc", () => ({
  orpcClient: { device: { list: api.list, revoke: api.revoke } },
}));
vi.mock("../../lib/browser-connection", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("../../lib/browser-connection")>();
  return {
    ...original,
    browserConnection: {
      ...original.browserConnection,
      mayRetryRead: () => true,
    },
  };
});
vi.mock("../../sign-in/sign-in-model", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../sign-in/sign-in-model")>()),
  loadAuthMethods: () => new Promise(() => undefined),
}));
vi.mock("./runtime-context", () => ({
  useOfflineRuntime: () => ({
    context: () => ({ deviceId: "0199c2d0-0000-7000-8000-000000000001" }),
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
const { revokeFailure } = await import("./devices-model");

const NOW = Date.parse("2026-12-15T15:00:00.000Z");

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

const TITLE = { level: 1, name: /^Aparelhos/ };
const ASK_PHONE = { name: "Revogar o aparelho Celular da Ana" };
const ASK_TABLET = { name: "Revogar o aparelho Tablet da Ana" };
const CONFIRM = { name: "Revogar aparelho" };
const CONFIRM_AND_END = { name: /^Revogar e encerrar/ };
const END_OTHERS = { name: /Encerrar também/ };

const NO_ANSWER = new TypeError("Failed to fetch");
const SERVER_DOWN = new ORPCError("INTERNAL_SERVER_ERROR", { status: 500 });
const UNCERTAIN_TEXT = (() => {
  const failure = revokeFailure(NO_ANSWER);
  return failure.kind === "message" ? failure.text : "";
})();

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, reject, resolve };
}

async function pass(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

function tap(button: HTMLElement) {
  act(() => {
    button.click();
  });
}

function focus(element: HTMLElement) {
  act(() => {
    element.focus();
  });
  expect(document.activeElement).toBe(element);
}

async function openAndConfirm(ask: { name: string }, tickBox = false) {
  tap(screen.getByRole("button", ask));
  await pass(0);
  if (tickBox) {
    tap(screen.getByRole("checkbox", END_OTHERS));
  }
  const confirm = screen.getByRole(
    "button",
    tickBox ? CONFIRM_AND_END : CONFIRM
  );
  focus(confirm);
  tap(confirm);
  await pass(0);
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  api.list.mockReset();
  api.revoke.mockReset();
});

afterEach(() => {
  cleanup();
  for (const stray of document.querySelectorAll(
    "[data-testid=outro-controle]"
  )) {
    stray.remove();
  }
  vi.useRealTimers();
});

describe.each([
  ["sem resposta", NO_ANSWER],
  ["com 500", SERVER_DOWN],
])(
  "Aparelhos: revogação em dúvida %s e a linha sai da lista",
  (_name, cause) => {
    it("a confirmação some, o foco vai ao título, o aviso de hoje fica no topo e só uma chamada de revogar", async () => {
      api.list
        .mockResolvedValueOnce({ devices: [CURRENT, PHONE] })
        .mockResolvedValue({ devices: [CURRENT] });
      api.revoke.mockRejectedValue(cause);
      render(<DevicesPage />);
      await pass(0);

      await openAndConfirm(ASK_PHONE);
      await pass(0);

      expect(screen.queryByText("Celular da Ana")).toBeNull();
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(screen.queryByRole("button", CONFIRM)).toBeNull();
      expect(document.activeElement).toBe(screen.getByRole("heading", TITLE));
      const alerts = screen.getAllByRole("alert");
      expect(alerts).toHaveLength(1);
      expect(alerts[0]?.textContent).toBe(UNCERTAIN_TEXT);
      expect(api.revoke).toHaveBeenCalledTimes(1);
    });
  }
);

describe("Aparelhos: revogação em dúvida, o que a releitura traz", () => {
  it("com o aparelho ainda na lista, a confirmação fica aberta com a escolha da caixa e o foco não se move", async () => {
    api.list.mockResolvedValue({ devices: [CURRENT, PHONE] });
    api.revoke.mockRejectedValue(NO_ANSWER);
    render(<DevicesPage />);
    await pass(0);

    await openAndConfirm(ASK_PHONE, true);
    const confirm = screen.getByRole("button", CONFIRM_AND_END);
    focus(confirm);
    await pass(0);

    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(
      (
        screen.getByRole("checkbox", END_OTHERS) as HTMLInputElement
      ).getAttribute("aria-checked")
    ).toBe("true");
    expect(screen.getAllByText(UNCERTAIN_TEXT).length).toBeGreaterThan(0);
    expect(document.activeElement).toBe(confirm);
  });

  it("com a releitura que falha, nada muda em relação a hoje", async () => {
    api.list
      .mockResolvedValueOnce({ devices: [CURRENT, PHONE] })
      .mockRejectedValue(new Error("leitura falhou"));
    api.revoke.mockRejectedValue(NO_ANSWER);
    render(<DevicesPage />);
    await pass(0);

    await openAndConfirm(ASK_PHONE, true);
    const confirm = screen.getByRole("button", CONFIRM_AND_END);
    focus(confirm);
    await pass(0);

    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(
      screen.getByRole("checkbox", END_OTHERS).getAttribute("aria-checked")
    ).toBe("true");
    expect(document.activeElement).toBe(confirm);
  });

  it("quem foi a outro controle antes de a releitura chegar fica onde está", async () => {
    const reread = deferred<{ devices: DeviceReadModel[] }>();
    api.list
      .mockResolvedValueOnce({ devices: [CURRENT, PHONE] })
      .mockReturnValueOnce(reread.promise);
    api.revoke.mockRejectedValue(NO_ANSWER);
    render(<DevicesPage />);
    await pass(0);

    await openAndConfirm(ASK_PHONE);
    const other = document.createElement("input");
    other.dataset.testid = "outro-controle";
    document.body.append(other);
    focus(other);

    reread.resolve({ devices: [CURRENT] });
    await pass(0);

    expect(screen.queryByText("Celular da Ana")).toBeNull();
    expect(document.activeElement).toBe(other);
  });

  it("com o aparelho que volta já revogado, a confirmação fecha e a caixa marcada não vai para a próxima", async () => {
    api.list
      .mockResolvedValueOnce({ devices: [CURRENT, PHONE, TABLET] })
      .mockResolvedValue({
        devices: [
          CURRENT,
          { ...PHONE, revokedAt: "2026-12-15T14:59:00.000Z" },
          TABLET,
        ],
      });
    api.revoke.mockRejectedValue(NO_ANSWER);
    render(<DevicesPage />);
    await pass(0);

    await openAndConfirm(ASK_PHONE, true);
    await pass(0);
    expect(screen.queryByText("Celular da Ana")).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();

    tap(screen.getByRole("button", ASK_TABLET));
    await pass(0);

    expect(
      screen.getByRole("checkbox", END_OTHERS).getAttribute("aria-checked")
    ).toBe("false");
  });

  it("abrir depois a confirmação de outro aparelho funciona, com a caixa desmarcada", async () => {
    api.list
      .mockResolvedValueOnce({ devices: [CURRENT, PHONE, TABLET] })
      .mockResolvedValue({ devices: [CURRENT, TABLET] });
    api.revoke.mockRejectedValue(NO_ANSWER);
    render(<DevicesPage />);
    await pass(0);

    await openAndConfirm(ASK_PHONE, true);
    await pass(0);
    expect(screen.queryByText("Celular da Ana")).toBeNull();

    tap(screen.getByRole("button", ASK_TABLET));
    await pass(0);

    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(
      screen.getByRole("checkbox", END_OTHERS).getAttribute("aria-checked")
    ).toBe("false");
    expect(screen.queryByText(UNCERTAIN_TEXT)).toBeNull();
  });
});

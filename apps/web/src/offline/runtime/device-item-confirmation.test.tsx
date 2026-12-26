// @vitest-environment happy-dom
import type { DeviceReadModel } from "@polaris/contracts";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  list: vi.fn(),
  revoke: vi.fn(),
}));
const browser = vi.hoisted(() => ({ online: true }));

vi.mock("../../lib/orpc", () => ({
  orpcClient: { device: { list: api.list, revoke: api.revoke } },
}));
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
  useRuntimeSnapshot: () => ({
    online: browser.online,
    phase: "ready",
    reason: null,
  }),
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

const ASK_PHONE = { name: "Revogar o aparelho Celular da Ana" };
const CONFIRM = { name: "Revogar aparelho" };
const KEEP = { name: "Manter aparelho" };
const END_OTHERS = { name: /Encerrar também/ };
const DIALOG_OF_PHONE = { name: /Celular da Ana/ };

const REVOKED = {
  endedCurrentSession: false,
  endedSessionCount: 0,
  revokedGrantIds: [] as string[],
};

async function pass(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

/** A press as a person makes it: the control takes the focus, then is clicked. */
async function press(element: HTMLElement) {
  act(() => {
    element.focus();
    element.click();
  });
  await pass(100);
}

const button = (query: { name: string | RegExp }) =>
  screen.getByRole("button", query);

async function openConfirmation() {
  const view = render(<DevicesPage />);
  await pass(0);
  await press(button(ASK_PHONE));
  return async (online: boolean) => {
    browser.online = online;
    view.rerender(<DevicesPage />);
    await pass(0);
  };
}

/** A revocation whose answer has not arrived yet. */
function hang() {
  api.revoke.mockReturnValue(new Promise(() => undefined));
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  api.list.mockReset();
  api.revoke.mockReset();
  api.list.mockResolvedValue({ devices: [CURRENT, PHONE] });
  api.revoke.mockResolvedValue(REVOKED);
  browser.online = true;
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Aparelhos: a confirmação de revogar diz de quem é", () => {
  it("o nome do diálogo, para quem usa leitor de tela, tem o nome do aparelho", async () => {
    await openConfirmation();

    expect(screen.getByRole("dialog", DIALOG_OF_PHONE)).toBeTruthy();
  });
});

describe("Aparelhos: a opção de encerrar as outras sessões", () => {
  it("desmarcada depois de marcada, a revogação não encerra as outras sessões", async () => {
    await openConfirmation();

    await press(screen.getByRole("checkbox", END_OTHERS));
    expect(
      screen.getByRole("checkbox", END_OTHERS).getAttribute("aria-checked")
    ).toBe("true");
    await press(screen.getByRole("checkbox", END_OTHERS));

    expect(
      screen.getByRole("checkbox", END_OTHERS).getAttribute("aria-checked")
    ).toBe("false");
    await press(button(CONFIRM));
    expect(api.revoke).toHaveBeenCalledWith({
      deviceId: PHONE.id,
      endOtherSessions: false,
    });
  });

  it("sem conexão a opção não muda", async () => {
    const connect = await openConfirmation();
    await connect(false);

    await press(screen.getByRole("checkbox", END_OTHERS));

    expect(
      screen.getByRole("checkbox", END_OTHERS).getAttribute("aria-checked")
    ).toBe("false");
  });
});

describe("Aparelhos: o que a confirmação não faz", () => {
  it("sem conexão, tocar em Revogar aparelho não pede a revogação", async () => {
    const connect = await openConfirmation();
    await connect(false);

    await press(button(CONFIRM));

    expect(api.revoke).not.toHaveBeenCalled();
  });

  it("um segundo toque enquanto revoga não pede de novo", async () => {
    hang();
    await openConfirmation();

    await press(button(CONFIRM));
    await press(button({ name: "Revogando…" }));

    expect(api.revoke).toHaveBeenCalledTimes(1);
  });

  it("enquanto revoga, Manter aparelho não fecha a confirmação", async () => {
    hang();
    await openConfirmation();
    await press(button(CONFIRM));

    await press(button(KEEP));

    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("antes de revogar, Esc fecha a confirmação", async () => {
    await openConfirmation();

    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    await pass(500);

    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("enquanto revoga, Esc não fecha a confirmação", async () => {
    hang();
    await openConfirmation();
    await press(button(CONFIRM));

    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    await pass(500);

    expect(screen.getByRole("dialog")).toBeTruthy();
  });
});

describe("Aparelhos: a revogação sem resposta", () => {
  it("o aviso continua na confirmação quando a conexão cai", async () => {
    const lost = new TypeError("Failed to fetch");
    const failure = revokeFailure(lost);
    expect(failure.kind).toBe("message");
    const text = failure.kind === "message" ? failure.text : "";
    api.revoke.mockRejectedValue(lost);
    const connect = await openConfirmation();
    await press(button(CONFIRM));

    await connect(false);

    expect(within(screen.getByRole("dialog")).getByText(text)).toBeTruthy();
  });
});

describe("Aparelhos: onde o foco fica depois da confirmação", () => {
  it("Manter aparelho fecha a confirmação e devolve o foco ao Revogar da linha", async () => {
    await openConfirmation();

    await press(button(KEEP));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(button(ASK_PHONE));
  });

  it("depois de ter cancelado uma vez, a revogação seguinte deixa o foco no título da tela", async () => {
    await openConfirmation();
    await press(button(KEEP));
    await press(button(ASK_PHONE));
    // a releitura ainda não chegou: a linha do aparelho revogado continua na tela
    api.list.mockReturnValue(new Promise(() => undefined));

    await press(button(CONFIRM));
    await pass(500);

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByRole("heading", { name: "Aparelhos" })
    );
  });
});

describe("Aparelhos: com uma revogação sem resposta e a confirmação já fechada", () => {
  const TABLET = device(
    "0199c2d0-0000-7000-8000-000000000003",
    "Tablet da Ana"
  );
  const NOTEBOOK = device(
    "0199c2d0-0000-7000-8000-000000000004",
    "Notebook da Ana"
  );
  const ASK_TABLET = { name: "Revogar o aparelho Tablet da Ana" };
  const ASK_NOTEBOOK = { name: "Revogar o aparelho Notebook da Ana" };

  it("o Revogar das outras linhas fica desligado e não abre outra", async () => {
    api.list.mockResolvedValue({
      devices: [CURRENT, PHONE, TABLET, NOTEBOOK],
    });
    const connect = await openConfirmation();
    // a primeira revogação dá certo, mas a releitura dela falha e a lista antiga fica
    api.list.mockRejectedValueOnce(new Error("sem releitura"));
    await press(button(CONFIRM));
    await press(button(ASK_TABLET));
    hang();
    await press(button(CONFIRM));
    // a conexão cai e volta: a releitura mostra que o tablet já saiu
    api.list.mockResolvedValue({ devices: [CURRENT, NOTEBOOK] });
    await connect(false);
    await connect(true);
    await pass(500);
    expect(screen.queryByRole("dialog")).toBeNull();

    await press(button(ASK_NOTEBOOK));

    expect(button(ASK_NOTEBOOK).getAttribute("aria-disabled")).toBe("true");
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

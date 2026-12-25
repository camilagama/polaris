// @vitest-environment happy-dom
import { ORPCError } from "@orpc/client";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type Mock,
  vi,
} from "vitest";
import { ClosedStoreLine } from "../home/closed-store-line";
import { closedStorePath } from "../lib/closed-store-path";
import { signInPath } from "../lib/sign-in-path";
import {
  type ClosedStore,
  copyClosedText,
  justClosedText,
  PANEL_REFRESH_RETRY,
  panelTitle,
  REFRESH_STATUS_BUTTON,
  SEE_COPY_LINK,
  UNDO_BACK,
  UNDO_BUTTON,
  UNDO_CONFIRM,
  UNDO_FRESH_SESSION_TEXT,
  UNDO_SENDING,
  UNDO_UNKNOWN_TEXT,
  UNDO_WINDOW_OVER_TEXT,
} from "./closed-store-model";
import { closedStoreLineText } from "./closed-stores-memory";

const server = vi.hoisted(() => ({
  closedStatus: vi.fn(),
  listClosed: vi.fn(),
  listClosedExports: vi.fn(),
  online: true,
  recoverClosure: vi.fn(),
  requestClosed: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    dataExport: {
      listClosed: server.listClosedExports,
      requestClosed: server.requestClosed,
    },
    organization: {
      closedStatus: server.closedStatus,
      listClosed: server.listClosed,
      recoverClosure: server.recoverClosure,
    },
  },
}));
vi.mock("../lib/browser-connection", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("../lib/browser-connection")>();
  return {
    ...original,
    browserConnection: {
      ...original.browserConnection,
      mayRetryRead: () => true,
    },
    useConnectionOnline: () => server.online,
  };
});
vi.mock("../offline/runtime/runtime-provider", () => ({
  IdleRuntimeProvider: ({ children }: { children: React.ReactNode }) =>
    children,
}));
vi.mock("../offline/runtime/logout-control", () => ({
  LogoutControl: () => null,
}));
vi.mock("./closed-queue-section", () => ({
  ClosedQueueSection: () => null,
}));

const { ClosedStorePage } = await import("./closed-store-page");

const NOW = Date.parse("2026-12-15T15:00:00.000Z");
const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const BROWSER_MAX_DELAY_MS = 2_147_483_647;
const DIALOG_SETTLE_MS = 500;
const STORE_ID = "0199c2d0-0000-7000-8000-00000000a001";
const OPEN_STORE: ClosedStore = {
  canRecover: true,
  deletableFrom: "2026-12-20T15:00:00.000Z",
  deletionDate: "2026-12-27",
  exportOpenUntil: "2026-12-27T15:00:00.000Z",
  id: STORE_ID,
  name: "Loja do teste",
  phase: "closing",
  recoverUntil: "2026-12-20T15:00:00.000Z",
  renewal: null,
  requestedAt: "2026-12-14T15:00:00.000Z",
  timezone: "America/Sao_Paulo",
};
const CLOSED_STORE: ClosedStore = {
  ...OPEN_STORE,
  canRecover: false,
  phase: "closed",
  recoverUntil: "2026-12-06T15:00:00.000Z",
};
const PURGED_STORE: ClosedStore = {
  ...CLOSED_STORE,
  deletableFrom: "2026-12-01T15:00:00.000Z",
  deletionDate: "2026-12-10",
  exportOpenUntil: "2026-12-10T15:00:00.000Z",
  phase: "purged",
};
const REQUEST_COPY = { name: "Pedir cópia dos dados" };
const NOT_RECOVERABLE = new ORPCError("CONFLICT", {
  data: { reason: "closure_not_recoverable" },
  status: 409,
});

let assign: Mock<(url: string | URL) => void>;

async function pass(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

function serve(store: ClosedStore) {
  server.closedStatus.mockResolvedValue({ organization: store });
  server.listClosed.mockResolvedValue({ organizations: [store] });
}

async function mountPage(search = `?loja=${STORE_ID}`) {
  window.history.replaceState(null, "", `/loja-encerrada${search}`);
  const view = render(<ClosedStorePage />);
  await pass(0);
  return view;
}

async function mountWith(store: ClosedStore) {
  serve(store);
  return await mountPage();
}

async function goOffline(view: ReturnType<typeof render>) {
  server.online = false;
  view.rerender(<ClosedStorePage />);
  await pass(0);
}

async function click(element: HTMLElement) {
  fireEvent.click(element);
  await pass(0);
}

const button = (name: string) => screen.getByRole("button", { name });
const inDialog = (name: string) =>
  within(screen.getByRole("dialog")).getByRole("button", { name });

async function undoOnce() {
  await click(button(UNDO_BUTTON));
  await click(inDialog(UNDO_CONFIRM));
  await pass(DIALOG_SETTLE_MS);
}

async function sendUndoWithoutAnswer() {
  server.recoverClosure.mockReturnValue(new Promise(() => undefined));
  await mountWith(OPEN_STORE);
  await click(button(UNDO_BUTTON));
  await click(inDialog(UNDO_CONFIRM));
}

/** Anchors an absence: the panel of the store is on screen, not the loading or the error state. */
function expectPanelLoaded() {
  expect(
    screen.getByRole("heading", { name: panelTitle(OPEN_STORE) })
  ).toBeTruthy();
}

function alertSaying(text: string) {
  const alert = screen
    .getAllByRole("alert")
    .find((element) => element.textContent === text);
  if (!alert) {
    throw new Error(`no alert says: ${text}`);
  }
  return alert;
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  server.online = true;
  for (const mock of [
    server.closedStatus,
    server.listClosed,
    server.listClosedExports,
    server.recoverClosure,
    server.requestClosed,
  ]) {
    mock.mockReset();
  }
  server.listClosedExports.mockResolvedValue({ exports: [] });
  window.localStorage.clear();
  assign = vi.fn<(url: string | URL) => void>();
  vi.spyOn(window.location, "assign").mockImplementation(assign);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("Loja encerrada: o que o painel lê e guarda", () => {
  it("um ?loja= que não é um identificador cai na lista da conta", async () => {
    serve(OPEN_STORE);
    await mountPage("?loja=abc");

    expect(server.listClosed).toHaveBeenCalledTimes(1);
    expect(server.closedStatus).not.toHaveBeenCalled();
    expect(button(UNDO_BUTTON)).toBeTruthy();
  });

  it.each([
    ["a loja do endereço", `?loja=${STORE_ID}`],
    ["a lista da conta", ""],
  ])(
    "depois de ler %s, o Início lembra a loja encerrada",
    async (_read, search) => {
      serve(OPEN_STORE);
      await mountPage(search);
      cleanup();

      render(<ClosedStoreLine activeIds={["outra-loja"]} />);

      expect(screen.getByRole("listitem").textContent).toContain(
        closedStoreLineText(OPEN_STORE.name)
      );
    }
  );

  // a delay past the limit of the browser fires at once, again and again
  it.each([
    ["todos os prazos vencidos", PURGED_STORE],
    [
      "o primeiro prazo a mais de 25 dias",
      {
        ...OPEN_STORE,
        exportOpenUntil: new Date(NOW + 60 * DAY_MS).toISOString(),
        recoverUntil: new Date(NOW + 30 * DAY_MS).toISOString(),
      },
    ],
  ])(
    "com %s, não pede ao navegador uma espera maior do que ele aceita",
    async (_case, store) => {
      const timeout = vi.spyOn(window, "setTimeout");

      await mountWith(store);

      expectPanelLoaded();
      const delays = timeout.mock.calls.map(([, delay]) => delay ?? 0);
      expect(delays.filter((delay) => delay > BROWSER_MAX_DELAY_MS)).toEqual(
        []
      );
    }
  );

  it("loja com os dados apagados não oferece o link da cópia", async () => {
    await mountWith(PURGED_STORE);

    expectPanelLoaded();
    expect(screen.queryByRole("link", { name: SEE_COPY_LINK })).toBeNull();
  });
});

describe("Loja encerrada: sem conexão", () => {
  it("Desfazer não abre a confirmação", async () => {
    const view = await mountWith(OPEN_STORE);
    await goOffline(view);

    await click(button(UNDO_BUTTON));

    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("Atualizar não chama o servidor", async () => {
    const view = await mountWith(OPEN_STORE);
    await goOffline(view);

    await click(button(REFRESH_STATUS_BUTTON));

    expect(server.closedStatus).toHaveBeenCalledTimes(1);
  });

  it("o pedido de cópia fica desligado e não sai", async () => {
    const view = await mountWith(OPEN_STORE);
    await goOffline(view);
    const request = screen.getByRole("button", REQUEST_COPY);

    await click(request);

    expect(request.getAttribute("aria-disabled")).toBe("true");
    expect(server.requestClosed).not.toHaveBeenCalled();
  });
});

describe("Loja encerrada: a cópia dos dados", () => {
  it("o prazo da cópia que vence com a tela aberta tira o pedido e diz que terminou", async () => {
    const store = {
      ...CLOSED_STORE,
      exportOpenUntil: new Date(NOW + MINUTE_MS).toISOString(),
    };
    await mountWith(store);
    expect(screen.getByRole("button", REQUEST_COPY)).toBeTruthy();

    await pass(MINUTE_MS + 1);

    expect(screen.queryByRole("button", REQUEST_COPY)).toBeNull();
    const copySection = document.getElementById(
      "copia-dos-dados"
    ) as HTMLElement;
    expect(within(copySection).getByText(copyClosedText(store))).toBeTruthy();
  });

  it("o pedido recusado porque o prazo acabou diz até quando valia", async () => {
    server.requestClosed.mockRejectedValue(
      new ORPCError("CONFLICT", {
        data: { reason: "closed_export_unavailable" },
        status: 409,
      })
    );
    await mountWith(OPEN_STORE);

    await click(screen.getByRole("button", REQUEST_COPY));

    expect(screen.getByText(copyClosedText(OPEN_STORE))).toBeTruthy();
  });

  it("Atualizar a situação não lê de novo a lista de cópias", async () => {
    await mountWith(OPEN_STORE);
    server.closedStatus.mockResolvedValue({ organization: { ...OPEN_STORE } });

    await click(button(REFRESH_STATUS_BUTTON));

    expect(server.closedStatus).toHaveBeenCalledTimes(2);
    expect(server.listClosedExports).toHaveBeenCalledTimes(1);
  });
});

describe("Loja encerrada: o desfazer em andamento", () => {
  it("o botão diz que está desfazendo", async () => {
    await sendUndoWithoutAnswer();

    expect(inDialog(UNDO_SENDING)).toBeTruthy();
  });

  it("Manter encerramento não fecha a confirmação", async () => {
    await sendUndoWithoutAnswer();

    await click(inDialog(UNDO_BACK));
    await pass(DIALOG_SETTLE_MS);

    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("Esc não fecha a confirmação", async () => {
    await sendUndoWithoutAnswer();

    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    await pass(DIALOG_SETTLE_MS);

    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("dois toques antes de a tela mudar mandam um pedido só", async () => {
    server.recoverClosure.mockReturnValue(new Promise(() => undefined));
    await mountWith(OPEN_STORE);
    await click(button(UNDO_BUTTON));
    const confirm = inDialog(UNDO_CONFIRM);

    act(() => {
      fireEvent.click(confirm);
      fireEvent.click(confirm);
    });
    await pass(0);

    expect(server.recoverClosure).toHaveBeenCalledTimes(1);
  });
});

describe("Loja encerrada: o desfazer recusado", () => {
  it("se a sessão caiu na releitura, vai para a entrada", async () => {
    server.recoverClosure.mockRejectedValue(NOT_RECOVERABLE);
    await mountWith(OPEN_STORE);
    server.closedStatus.mockRejectedValue(new ORPCError("UNAUTHORIZED"));

    await undoOnce();

    expect(assign).toHaveBeenCalledWith(
      signInPath({
        reason: "sessao",
        returnTo: `/loja-encerrada?loja=${STORE_ID}`,
      })
    );
  });

  it("com o prazo encerrado segundo o servidor, o botão Desfazer sai", async () => {
    server.recoverClosure.mockRejectedValue(NOT_RECOVERABLE);
    await mountWith(OPEN_STORE);
    server.closedStatus.mockResolvedValue({
      organization: { ...OPEN_STORE, canRecover: false },
    });

    await undoOnce();

    expect(screen.getByText(UNDO_WINDOW_OVER_TEXT)).toBeTruthy();
    expect(screen.queryByRole("button", { name: UNDO_BUTTON })).toBeNull();
  });

  it("abrir a confirmação de novo tira o aviso da tentativa anterior", async () => {
    server.recoverClosure.mockRejectedValue(
      new ORPCError("FORBIDDEN", {
        data: { reason: "fresh_session_required" },
      })
    );
    await mountWith(OPEN_STORE);
    await undoOnce();
    expect(screen.getByText(UNDO_FRESH_SESSION_TEXT)).toBeTruthy();

    await click(button(UNDO_BUTTON));

    expect(screen.queryByText(UNDO_FRESH_SESSION_TEXT)).toBeNull();
  });

  it("o resultado desconhecido tem cor de atenção, não de erro", async () => {
    server.recoverClosure.mockRejectedValue(new TypeError("Failed to fetch"));
    await mountWith(OPEN_STORE);

    await undoOnce();

    const { className } = alertSaying(UNDO_UNKNOWN_TEXT);
    expect(className).toContain("text-warning");
    expect(className).not.toContain("text-destructive");
  });
});

describe("Loja encerrada: chegada, sessão e foco", () => {
  const justClosedSearch = () =>
    new URL(
      closedStorePath({ justClosed: true, storeId: STORE_ID }),
      window.location.origin
    ).search;

  it("quem acabou de encerrar lê o aviso, e o endereço deixa de repeti-lo", async () => {
    serve(OPEN_STORE);
    await mountPage(justClosedSearch());
    expect(screen.getByText(justClosedText(OPEN_STORE))).toBeTruthy();
    cleanup();

    render(<ClosedStorePage />);
    await pass(0);

    expectPanelLoaded();
    expect(screen.queryByText(justClosedText(OPEN_STORE))).toBeNull();
  });

  it("quem só abriu o painel não lê o aviso de quem acabou de encerrar", async () => {
    await mountWith(OPEN_STORE);

    expectPanelLoaded();
    expect(screen.queryByText(justClosedText(OPEN_STORE))).toBeNull();
  });

  it("sem sessão na primeira leitura, vai para a entrada", async () => {
    server.closedStatus.mockRejectedValue(new ORPCError("UNAUTHORIZED"));

    await mountPage();

    expect(assign).toHaveBeenCalledWith(
      signInPath({
        reason: "sessao",
        returnTo: `/loja-encerrada?loja=${STORE_ID}`,
      })
    );
  });

  it("o Tentar novamente que dá certo leva o foco ao título", async () => {
    await mountWith(OPEN_STORE);
    server.closedStatus.mockRejectedValueOnce(new ORPCError("FORBIDDEN"));
    await click(button(REFRESH_STATUS_BUTTON));

    await click(button(PANEL_REFRESH_RETRY));

    expect(document.activeElement).toBe(
      screen.getByRole("heading", { level: 1 })
    );
  });
});

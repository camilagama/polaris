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
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type ClosedStore,
  REFRESH_STATUS_BUTTON,
  UNDO_BUTTON,
  UNDO_CONFIRM,
} from "./closed-store-model";

const server = vi.hoisted(() => ({
  closedStatus: vi.fn(),
  listClosed: vi.fn(),
  listClosedExports: vi.fn(),
  recoverClosure: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    dataExport: {
      listClosed: server.listClosedExports,
      requestClosed: vi.fn(),
    },
    organization: {
      closedStatus: server.closedStatus,
      listClosed: server.listClosed,
      recoverClosure: server.recoverClosure,
    },
  },
}));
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
const WINDOW_MS = 60_000;
const CLOSE_SETTLE_MS = 500;
const STORE_ID = "0199c2d0-0000-7000-8000-00000000a001";
const OPEN_STORE: ClosedStore = {
  canRecover: true,
  deletableFrom: "2026-12-20T15:00:00.000Z",
  deletionDate: "2026-12-27",
  exportOpenUntil: "2026-12-27T15:00:00.000Z",
  id: STORE_ID,
  name: "Loja do teste",
  phase: "closing",
  recoverUntil: new Date(NOW + WINDOW_MS).toISOString(),
  renewal: null,
  requestedAt: "2026-12-14T15:00:00.000Z",
  timezone: "America/Sao_Paulo",
};
const PAST_STORE: ClosedStore = {
  ...OPEN_STORE,
  recoverUntil: new Date(NOW - WINDOW_MS).toISOString(),
};

async function pass(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

async function endWindow() {
  await pass(WINDOW_MS + 1);
  await pass(CLOSE_SETTLE_MS);
}

async function mountWith(store: ClosedStore) {
  server.closedStatus.mockResolvedValue({ organization: store });
  window.history.replaceState(null, "", `/loja-encerrada?loja=${STORE_ID}`);
  render(<ClosedStorePage />);
  await pass(0);
}

function title() {
  const element = document.getElementById("titulo-do-painel");
  if (element === null) {
    throw new Error("panel title not found");
  }
  return element;
}

function undoButton() {
  return screen.getByRole("button", { name: UNDO_BUTTON });
}

async function openConfirmation() {
  fireEvent.click(undoButton());
  await pass(0);
  const dialog = screen.getByRole("dialog");
  within(dialog).getByRole("button", { name: UNDO_CONFIRM });
  return dialog;
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  for (const mock of Object.values(server)) {
    mock.mockReset();
  }
  server.listClosedExports.mockResolvedValue({ exports: [] });
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("Loja encerrada: o prazo de desfazer acaba com a tela aberta", () => {
  it("with the focus on Desfazer, the button leaves and the focus goes to the panel title", async () => {
    await mountWith(OPEN_STORE);
    undoButton().focus();
    expect(document.activeElement).toBe(undoButton());

    await endWindow();

    expect(screen.queryByRole("button", { name: UNDO_BUTTON })).toBeNull();
    expect(document.activeElement).toBe(title());
  });

  it("with the confirmation open and nothing sent, it closes and the focus goes to the panel title", async () => {
    await mountWith(OPEN_STORE);
    await openConfirmation();
    await pass(CLOSE_SETTLE_MS);
    expect(screen.getByRole("dialog").contains(document.activeElement)).toBe(
      true
    );

    await endWindow();

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("button", { name: UNDO_BUTTON })).toBeNull();
    expect(document.activeElement).toBe(title());
  });

  it("with the focus on another control, it stays there", async () => {
    await mountWith(OPEN_STORE);
    const refresh = screen.getByRole("button", { name: REFRESH_STATUS_BUTTON });
    refresh.focus();

    await endWindow();

    expect(screen.queryByRole("button", { name: UNDO_BUTTON })).toBeNull();
    expect(document.activeElement).toBe(refresh);
  });

  it("with the screen opened after the deadline, the focus is left as it is today", async () => {
    await mountWith(PAST_STORE);

    expect(screen.queryByRole("button", { name: UNDO_BUTTON })).toBeNull();
    expect(document.activeElement).toBe(document.body);

    await endWindow();

    expect(document.activeElement).toBe(document.body);
  });

  it("with the undo already on its way, the deadline leaves the dialog open and the refusal that closes it keeps the focus on its notice", async () => {
    let refuse: (error: unknown) => void = () => undefined;
    server.recoverClosure.mockReturnValue(
      new Promise((_done, fail) => {
        refuse = fail;
      })
    );
    await mountWith(OPEN_STORE);
    const dialog = await openConfirmation();
    fireEvent.click(within(dialog).getByRole("button", { name: UNDO_CONFIRM }));
    await pass(0);
    expect(server.recoverClosure).toHaveBeenCalledTimes(1);

    await endWindow();

    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(document.activeElement).not.toBe(title());

    refuse(new ORPCError("SERVICE_UNAVAILABLE"));
    await pass(0);
    await pass(CLOSE_SETTLE_MS);

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("alert"));
  });
});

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
import { REOPENED_PATH } from "../lib/closed-store-path";
import { PREFERRED_ORGANIZATION_KEY } from "../lib/current-organization-model";
import {
  type ClosedStore,
  PANEL_LOADING_TEXT,
  PANEL_NOT_FOUND_TEXT,
  PANEL_REFRESH_FAILED_TEXT,
  PANEL_REFRESHING,
  REFRESH_STATUS_BUTTON,
  UNDO_BUTTON,
  UNDO_CONFIRM,
  UNDO_NOT_RECOVERABLE_UNKNOWN_TEXT,
  UNDO_UNKNOWN_TEXT,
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
vi.mock("../lib/browser-connection", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("../lib/browser-connection")>();
  return {
    ...original,
    browserConnection: {
      ...original.browserConnection,
      mayRetryRead: () => true,
    },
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
const STORE_ID = "0199c2d0-0000-7000-8000-00000000a001";
const STORE: ClosedStore = {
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
const STATUS_TITLE = "Situação";
const IN_DOUBT = new ORPCError("SERVICE_UNAVAILABLE");
const NOT_RECOVERABLE = new ORPCError("CONFLICT", {
  data: { reason: "closure_not_recoverable" },
  status: 409,
});
const READ_FAILED = new ORPCError("FORBIDDEN");

const READS = [
  {
    empty: { organization: null },
    fresh: () => ({ organization: { ...STORE } }),
    full: { organization: STORE },
    label: "closedStatus (the store of the address)",
    search: `?loja=${STORE_ID}`,
    server: server.closedStatus,
  },
  {
    empty: { organizations: [] },
    fresh: () => ({ organizations: [{ ...STORE }] }),
    full: { organizations: [STORE] },
    label: "listClosed (the stores of the account)",
    search: "",
    server: server.listClosed,
  },
];

let assign: Mock<(url: string | URL) => void>;

function mountPage(search: string) {
  window.history.replaceState(null, "", `/loja-encerrada${search}`);
  return render(<ClosedStorePage />);
}

async function pass(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

async function undoOnce() {
  fireEvent.click(screen.getByRole("button", { name: UNDO_BUTTON }));
  await pass(0);
  const dialog = screen.getByRole("dialog");
  fireEvent.click(within(dialog).getByRole("button", { name: UNDO_CONFIRM }));
  await pass(0);
}

async function refresh() {
  fireEvent.click(screen.getByRole("button", { name: REFRESH_STATUS_BUTTON }));
  await pass(0);
}

function expectRefreshReady() {
  const button = screen.getByRole("button", { name: REFRESH_STATUS_BUTTON });
  expect(button.getAttribute("aria-disabled")).toBeNull();
  expect(screen.queryByText(PANEL_REFRESHING)).toBeNull();
}

function expectReopenedOnce() {
  expect(assign).toHaveBeenCalledTimes(1);
  expect(assign).toHaveBeenCalledWith(REOPENED_PATH);
  expect(window.localStorage.getItem(PREFERRED_ORGANIZATION_KEY)).toBe(
    STORE_ID
  );
  expect(screen.getByText(PANEL_LOADING_TEXT)).toBeTruthy();
  expect(screen.queryByText(PANEL_NOT_FOUND_TEXT)).toBeNull();
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  for (const mock of Object.values(server)) {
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

describe.each(READS)(
  "Loja encerrada: a read started before the undo, reading $label",
  (read) => {
    it("a late answer that still brings the store keeps the doubt and the notice, and the next Atualizar without it goes to the Início once", async () => {
      read.server.mockResolvedValueOnce(read.full);
      server.recoverClosure.mockRejectedValue(IN_DOUBT);

      mountPage(read.search);
      await pass(0);
      expect(screen.getByText(STATUS_TITLE)).toBeTruthy();

      const slow = deferred<unknown>();
      read.server.mockReturnValueOnce(slow.promise);
      await refresh();
      expect(screen.getByText(PANEL_REFRESHING)).toBeTruthy();

      await undoOnce();
      expect(screen.getByText(UNDO_UNKNOWN_TEXT)).toBeTruthy();

      slow.resolve(read.fresh());
      await pass(0);
      expect(screen.getByText(UNDO_UNKNOWN_TEXT)).toBeTruthy();
      expectRefreshReady();
      expect(assign).not.toHaveBeenCalled();

      read.server.mockResolvedValueOnce(read.empty);
      await refresh();

      expectReopenedOnce();
      expect(server.recoverClosure).toHaveBeenCalledTimes(1);
      expect(read.server).toHaveBeenCalledTimes(3);
    });

    it("a late answer without the store goes to the Início as reopened", async () => {
      read.server.mockResolvedValueOnce(read.full);
      server.recoverClosure.mockRejectedValue(IN_DOUBT);

      mountPage(read.search);
      await pass(0);

      const slow = deferred<unknown>();
      read.server.mockReturnValueOnce(slow.promise);
      await refresh();
      await undoOnce();

      slow.resolve(read.empty);
      await pass(0);

      expectReopenedOnce();
    });

    it("a late failure keeps the notice and gives the button back", async () => {
      read.server.mockResolvedValueOnce(read.full);
      server.recoverClosure.mockRejectedValue(IN_DOUBT);

      mountPage(read.search);
      await pass(0);

      const slow = deferred<unknown>();
      read.server.mockReturnValueOnce(slow.promise);
      await refresh();
      await undoOnce();

      slow.resolve(Promise.reject(READ_FAILED));
      await pass(0);
      expect(screen.getByText(UNDO_UNKNOWN_TEXT)).toBeTruthy();
      expect(screen.getByText(PANEL_REFRESH_FAILED_TEXT)).toBeTruthy();

      read.server.mockResolvedValueOnce(read.empty);
      await refresh();
      expectReopenedOnce();
    });

    it("a read started after the doubt that brings the store ends it", async () => {
      read.server.mockResolvedValue(read.full);
      server.recoverClosure.mockRejectedValue(IN_DOUBT);

      mountPage(read.search);
      await pass(0);
      await undoOnce();

      await refresh();
      expect(screen.getByText(STATUS_TITLE)).toBeTruthy();

      read.server.mockResolvedValue(read.empty);
      await refresh();
      expect(assign).not.toHaveBeenCalled();
      expect(screen.getByText(PANEL_NOT_FOUND_TEXT)).toBeTruthy();
    });

    it("a refusal that settles the matter after a doubt ends it: the Atualizar without the store says it was not found", async () => {
      read.server.mockResolvedValueOnce(read.full);
      server.recoverClosure.mockRejectedValueOnce(IN_DOUBT);

      mountPage(read.search);
      await pass(0);
      await undoOnce();
      expect(screen.getByText(UNDO_UNKNOWN_TEXT)).toBeTruthy();
      await pass(1000);

      server.recoverClosure.mockRejectedValueOnce(NOT_RECOVERABLE);
      server.closedStatus.mockResolvedValueOnce({
        organization: { ...STORE, canRecover: false, phase: "closing" },
      });
      await undoOnce();
      expect(screen.queryByText(UNDO_NOT_RECOVERABLE_UNKNOWN_TEXT)).toBeNull();

      read.server.mockResolvedValueOnce(read.empty);
      await refresh();

      expect(assign).not.toHaveBeenCalled();
      expect(screen.getByText(PANEL_NOT_FOUND_TEXT)).toBeTruthy();
    });
  }
);

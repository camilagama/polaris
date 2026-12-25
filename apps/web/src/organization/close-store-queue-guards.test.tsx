// @vitest-environment happy-dom
import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LogoutWorkspace } from "../offline/logout-guard";
import { CloseStoreSection } from "./close-store-section";
import {
  CLOSE_BACK_BUTTON,
  CLOSE_OPEN_BUTTON,
  closeDialogTitle,
  QUEUE_CHECKING_TEXT,
} from "./closure-model";

const STORE_NAME = "Loja da Ana";
const ORGANIZATION_ID = "0199c2d0-0000-7000-8000-00000000a001";
const TITLE = { name: closeDialogTitle(STORE_NAME) };
const RETRY = { name: "Tentar novamente" };
const WAITING_THREE = /Este aparelho guarda 3 alterações/;

const device = vi.hoisted(() => {
  const logoutWorkspaces = vi.fn();
  return {
    logoutWorkspaces,
    runtime: { logoutWorkspaces },
    snapshot: {
      counts: { pending: 0, rejected: 0, sending: 0 },
      phase: "unavailable",
    },
  };
});

vi.mock("../offline/runtime/runtime-context", () => ({
  useOfflineRuntime: () => device.runtime,
  useRuntimeSnapshot: () => device.snapshot,
}));
vi.mock("../offline/outbox/outbox-on-disk", () => ({
  anyOutboxOnDisk: () => Promise.resolve(false),
}));
vi.mock("../lib/browser-connection", () => ({
  useConnectionOnline: () => true,
}));
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    organization: { closureFacts: vi.fn(), requestClosure: vi.fn() },
  },
}));
vi.mock("../lib/current-organization", () => ({
  useCurrentOrganization: () => ({
    billingSelfService: false,
    organization: { name: STORE_NAME },
    organizationId: ORGANIZATION_ID,
  }),
}));

function workspaceWith(pending: number): LogoutWorkspace {
  return {
    label: ORGANIZATION_ID,
    outbox: {
      snapshot: () =>
        Promise.resolve({
          blockedBy: null,
          commands: Array.from({ length: pending }, () => ({
            type: "sale.confirm",
          })),
          pending,
          rejected: 0,
          sending: 0,
        }),
    } as unknown as LogoutWorkspace["outbox"],
    purge: () => Promise.reject(new Error("never purged here")),
    release: () => undefined,
    trySync: () => Promise.reject(new Error("never sent here")),
  };
}

function deferred<T>() {
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise<T>((_done, fail) => {
    reject = fail;
  });
  return { promise, reject };
}

const unreadable = () => Promise.reject(new Error("indexeddb fechado"));
const holding = (pending: number) => Promise.resolve([workspaceWith(pending)]);

beforeEach(() => {
  device.logoutWorkspaces.mockReset();
});

afterEach(cleanup);

async function open(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: CLOSE_OPEN_BUTTON }));
  return await screen.findByRole("dialog", TITLE);
}

async function close(
  user: ReturnType<typeof userEvent.setup>,
  dialog: HTMLElement
) {
  await user.click(
    within(dialog).getByRole("button", { name: CLOSE_BACK_BUTTON })
  );
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
}

describe("Encerrar a loja: a fila é a de quando o diálogo abre", () => {
  it("uma venda guardada depois de a tela carregar aparece ao abrir o diálogo", async () => {
    device.logoutWorkspaces.mockImplementation(() => holding(0));
    const user = userEvent.setup();
    render(<CloseStoreSection />);
    await act(async () => {
      await Promise.resolve();
    });
    device.logoutWorkspaces.mockImplementation(() => holding(3));

    const dialog = await open(user);

    expect(await within(dialog).findByText(WAITING_THREE)).toBeTruthy();
  });

  it("reabrir depois de uma releitura que falhou mostra que está conferindo, não o erro antigo", async () => {
    device.logoutWorkspaces.mockImplementation(unreadable);
    const user = userEvent.setup();
    render(<CloseStoreSection />);
    const dialog = await open(user);
    await user.click(await within(dialog).findByRole("button", RETRY));
    await waitFor(() =>
      expect(device.logoutWorkspaces).toHaveBeenCalledTimes(2)
    );
    await close(user, dialog);
    device.logoutWorkspaces.mockReturnValue(new Promise(() => undefined));

    const reopened = await open(user);

    expect(within(reopened).getByText(QUEUE_CHECKING_TEXT)).toBeTruthy();
    expect(within(reopened).queryByRole("alert")).toBeNull();
  });

  it("a releitura que falha não leva ao título quem saiu do botão", async () => {
    const second = deferred<LogoutWorkspace[]>();
    device.logoutWorkspaces
      .mockImplementationOnce(unreadable)
      .mockReturnValue(second.promise);
    const user = userEvent.setup();
    render(<CloseStoreSection />);
    const dialog = await open(user);
    const button = await within(dialog).findByRole("button", RETRY);
    await user.click(button);
    act(() => button.blur());
    const title = within(dialog).getByRole("heading", TITLE);

    await act(async () => {
      second.reject(new Error("de novo"));
      await second.promise.catch(() => undefined);
    });

    await waitFor(() =>
      expect(button.getAttribute("aria-disabled")).toBeNull()
    );
    expect(document.activeElement).not.toBe(title);
  });
});

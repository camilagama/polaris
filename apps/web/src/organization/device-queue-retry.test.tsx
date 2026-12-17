// @vitest-environment happy-dom
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { withoutRetryAsk } from "../lib/retry-notice";
import type { LogoutWorkspace } from "../offline/logout-guard";
import { CloseStoreSection } from "./close-store-section";
import {
  DISCARD_BUTTON,
  DISCARD_CONFIRM,
  DISCARD_DONE_TEXT,
  DISCARD_UNREAD_TEXT,
  leftText,
  QUEUE_EMPTY_TEXT,
  QUEUE_SECTION_TITLE,
  windowText,
} from "./closed-queue-model";
import { ClosedQueueSection } from "./closed-queue-section";
import type { ClosedStore } from "./closed-store-model";
import {
  CLOSE_CONFIRM_BUTTON,
  CLOSE_OPEN_BUTTON,
  closeDialogTitle,
  confirmationLabel,
  QUEUE_CHECKING_TEXT,
  QUEUE_UNREADABLE_TEXT,
} from "./closure-model";

const STORE_NAME = "Loja da Ana";
const ORGANIZATION_ID = "0199c2d0-0000-7000-8000-00000000a001";
const RETRY = { name: "Tentar novamente" };
const WAITING_THREE = /Este aparelho guarda 3 alterações/;

const device = vi.hoisted(() => {
  const discardClosedQueue = vi.fn();
  const logoutWorkspaces = vi.fn();
  return {
    anyOutboxOnDisk: vi.fn(),
    discardClosedQueue,
    logoutWorkspaces,
    runtime: { discardClosedQueue, logoutWorkspaces },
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
  anyOutboxOnDisk: device.anyOutboxOnDisk,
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
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, reject, resolve };
}

const unreadable = () => Promise.reject(new Error("indexeddb fechado"));
const holding = (pending: number) => Promise.resolve([workspaceWith(pending)]);

beforeEach(() => {
  device.anyOutboxOnDisk.mockReset();
  device.anyOutboxOnDisk.mockResolvedValue(false);
  device.discardClosedQueue.mockReset();
  device.logoutWorkspaces.mockReset();
});

afterEach(cleanup);

async function openDialog() {
  const user = userEvent.setup();
  render(<CloseStoreSection />);
  await user.click(screen.getByRole("button", { name: CLOSE_OPEN_BUTTON }));
  const dialog = await screen.findByRole("dialog", {
    name: closeDialogTitle(STORE_NAME),
  });
  return { dialog, user };
}

const confirmOf = (dialog: HTMLElement) =>
  within(dialog).getByRole("button", { name: CLOSE_CONFIRM_BUTTON });

describe("Encerrar a loja: a fila do aparelho que não deu para conferir", () => {
  it("oferece Tentar novamente, e com a fila vazia o aviso sai e o nome libera o botão sem recarregar", async () => {
    device.logoutWorkspaces
      .mockImplementationOnce(unreadable)
      .mockReturnValue(holding(0));
    const { dialog, user } = await openDialog();

    const alert = await within(dialog).findByRole("alert");
    expect(alert.textContent).toContain(QUEUE_UNREADABLE_TEXT);
    expect(alert.textContent).not.toContain("Recarregue");
    expect(confirmOf(dialog).getAttribute("aria-disabled")).toBe("true");
    const describedBy = confirmOf(dialog).getAttribute("aria-describedby");
    expect(describedBy).toBe("close-store-queue-unreadable");
    expect(document.getElementById(describedBy ?? "")?.textContent).toBe(
      withoutRetryAsk(QUEUE_UNREADABLE_TEXT)
    );
    expect(dialog.querySelector("#close-store-queue")?.contains(alert)).toBe(
      true
    );

    await user.click(within(dialog).getByRole("button", RETRY));
    await waitFor(() => expect(within(dialog).queryByRole("alert")).toBeNull());
    expect(device.logoutWorkspaces).toHaveBeenCalledTimes(2);

    await user.type(
      within(dialog).getByRole("textbox", {
        name: confirmationLabel(STORE_NAME),
      }),
      STORE_NAME
    );
    expect(confirmOf(dialog).getAttribute("aria-disabled")).toBeNull();
  });

  it("a releitura que encontra alterações mostra a frase de hoje e o encerramento segue travado", async () => {
    device.logoutWorkspaces
      .mockImplementationOnce(unreadable)
      .mockReturnValue(holding(3));
    const { dialog, user } = await openDialog();
    await user.click(await within(dialog).findByRole("button", RETRY));

    await within(dialog).findByText(WAITING_THREE);
    expect(within(dialog).queryByRole("button", RETRY)).toBeNull();
    expect(confirmOf(dialog).getAttribute("aria-disabled")).toBe("true");
  });

  it("uma leitura por vez: o segundo toque não faz nada, o botão fica desligado com o foco, e ao falhar de novo volta a ligar e o foco continua nele", async () => {
    const second = deferred<LogoutWorkspace[]>();
    device.logoutWorkspaces
      .mockImplementationOnce(unreadable)
      .mockReturnValueOnce(second.promise)
      .mockImplementation(unreadable);
    const { dialog, user } = await openDialog();
    const button = await within(dialog).findByRole("button", RETRY);

    await user.click(button);
    await user.click(button);
    expect(device.logoutWorkspaces).toHaveBeenCalledTimes(2);
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(within(dialog).queryByText(QUEUE_CHECKING_TEXT)).toBeNull();
    expect(document.activeElement).toBe(button);

    second.reject(new Error("de novo"));
    await waitFor(() =>
      expect(button.getAttribute("aria-disabled")).toBeNull()
    );
    expect(within(dialog).getByRole("button", RETRY)).toBe(button);
    expect(document.activeElement).toBe(button);
    expect(device.logoutWorkspaces).toHaveBeenCalledTimes(2);
  });

  it("a releitura certa leva o foco ao título do diálogo", async () => {
    device.logoutWorkspaces
      .mockImplementationOnce(unreadable)
      .mockReturnValue(holding(0));
    const { dialog, user } = await openDialog();
    await user.click(await within(dialog).findByRole("button", RETRY));

    await waitFor(() =>
      expect(document.activeElement).toBe(
        within(dialog).getByRole("heading", {
          name: closeDialogTitle(STORE_NAME),
        })
      )
    );
  });

  it("quem foi a outro controle durante a leitura fica onde está", async () => {
    const second = deferred<LogoutWorkspace[]>();
    device.logoutWorkspaces
      .mockImplementationOnce(unreadable)
      .mockReturnValue(second.promise);
    const { dialog, user } = await openDialog();
    await user.click(await within(dialog).findByRole("button", RETRY));
    const field = within(dialog).getByRole("textbox", {
      name: confirmationLabel(STORE_NAME),
    });
    await user.click(field);

    second.resolve([workspaceWith(0)]);
    await waitFor(() => expect(within(dialog).queryByRole("alert")).toBeNull());
    expect(document.activeElement).toBe(field);
  });

  it("fechar e abrir o diálogo começa uma leitura nova", async () => {
    device.logoutWorkspaces.mockImplementation(unreadable);
    const { dialog, user } = await openDialog();
    await user.click(await within(dialog).findByRole("button", RETRY));
    await waitFor(() =>
      expect(device.logoutWorkspaces).toHaveBeenCalledTimes(2)
    );

    await user.click(within(dialog).getByRole("button", { name: "Voltar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await user.click(screen.getByRole("button", { name: CLOSE_OPEN_BUTTON }));

    await waitFor(() =>
      expect(device.logoutWorkspaces).toHaveBeenCalledTimes(3)
    );
    expect(await screen.findByRole("alert")).toBeTruthy();
  });
});

const STORE: ClosedStore = {
  canRecover: false,
  deletableFrom: "2026-12-20T15:00:00.000Z",
  deletionDate: "2026-12-27",
  exportOpenUntil: "2026-12-27T15:00:00.000Z",
  id: ORGANIZATION_ID,
  name: STORE_NAME,
  phase: "closed",
  recoverUntil: "2026-12-06T15:00:00.000Z",
  renewal: null,
  requestedAt: "2026-11-20T15:00:00.000Z",
  timezone: "America/Sao_Paulo",
};

const titleOf = () =>
  screen.getByRole("heading", { name: QUEUE_SECTION_TITLE });

describe("Neste aparelho: a fila que não deu para conferir", () => {
  it("oferece Tentar novamente sem pedir para recarregar; achando alterações mostra a frase de hoje com o Descartar", async () => {
    device.logoutWorkspaces
      .mockImplementationOnce(unreadable)
      .mockReturnValue(holding(2));
    const user = userEvent.setup();
    render(<ClosedQueueSection store={STORE} />);

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(QUEUE_UNREADABLE_TEXT);
    expect(alert.textContent).not.toContain("Recarregue");
    expect(screen.queryByRole("button", { name: DISCARD_BUTTON })).toBeNull();

    await user.click(within(alert).getByRole("button", RETRY));
    await screen.findByRole("button", { name: DISCARD_BUTTON });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("com a loja ainda podendo voltar, a releitura mostra a frase da janela e nenhum Descartar", async () => {
    device.logoutWorkspaces
      .mockImplementationOnce(unreadable)
      .mockReturnValue(holding(2));
    const user = userEvent.setup();
    render(
      <ClosedQueueSection
        store={{ ...STORE, canRecover: true, phase: "closing" }}
      />
    );
    await user.click(await screen.findByRole("button", RETRY));

    await screen.findByText(windowText(2));
    expect(screen.queryByRole("button", { name: DISCARD_BUTTON })).toBeNull();
  });

  it("a releitura vazia diz que não há nada guardado, em status, com o foco no título", async () => {
    device.logoutWorkspaces
      .mockImplementationOnce(unreadable)
      .mockReturnValue(holding(0));
    const user = userEvent.setup();
    render(<ClosedQueueSection store={STORE} />);
    await user.click(await screen.findByRole("button", RETRY));

    const status = await screen.findByRole("status");
    expect(status.textContent).toBe(QUEUE_EMPTY_TEXT);
    expect(screen.queryByRole("alert")).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(titleOf()));
  });

  it("uma leitura por vez: dois toques leem uma vez, o botão fica desligado com o foco, e ao falhar de novo volta a ligar e o foco continua nele", async () => {
    const second = deferred<LogoutWorkspace[]>();
    device.logoutWorkspaces
      .mockImplementationOnce(unreadable)
      .mockReturnValueOnce(second.promise)
      .mockImplementation(unreadable);
    const user = userEvent.setup();
    render(<ClosedQueueSection store={STORE} />);
    const button = await screen.findByRole("button", RETRY);

    await user.click(button);
    await user.click(button);
    expect(device.logoutWorkspaces).toHaveBeenCalledTimes(2);
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(document.activeElement).toBe(button);

    second.reject(new Error("de novo"));
    await waitFor(() =>
      expect(button.getAttribute("aria-disabled")).toBeNull()
    );
    expect(screen.getByRole("button", RETRY)).toBe(button);
    expect(document.activeElement).toBe(button);
  });

  it("quem foi a outro controle durante a leitura fica onde está", async () => {
    const second = deferred<LogoutWorkspace[]>();
    device.logoutWorkspaces
      .mockImplementationOnce(unreadable)
      .mockReturnValue(second.promise);
    const user = userEvent.setup();
    render(
      <>
        <ClosedQueueSection store={STORE} />
        <button type="button">Outro controle</button>
      </>
    );
    await user.click(await screen.findByRole("button", RETRY));
    const other = screen.getByRole("button", { name: "Outro controle" });
    await user.click(other);
    expect(document.activeElement).toBe(other);

    second.resolve([workspaceWith(0)]);
    const status = await screen.findByRole("status");
    expect(status.textContent).toBe(QUEUE_EMPTY_TEXT);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.activeElement).toBe(other);
  });

  describe("depois de um descarte que não pôde ser conferido", () => {
    async function discardUnread() {
      device.logoutWorkspaces
        .mockReturnValueOnce(holding(2))
        .mockImplementationOnce(unreadable);
      device.discardClosedQueue.mockResolvedValue(undefined);
      const user = userEvent.setup();
      render(<ClosedQueueSection store={STORE} />);
      await user.click(
        await screen.findByRole("button", { name: DISCARD_BUTTON })
      );
      const dialog = await screen.findByRole("dialog");
      await user.click(
        within(dialog).getByRole("button", { name: DISCARD_CONFIRM })
      );
      await screen.findByText(DISCARD_UNREAD_TEXT);
      return user;
    }

    it("há um aviso só, o do descarte, com o botão embaixo", async () => {
      await discardUnread();

      expect(screen.getAllByRole("alert")).toHaveLength(1);
      expect(screen.queryByText(QUEUE_UNREADABLE_TEXT)).toBeNull();
      expect(screen.getAllByRole("button", RETRY)).toHaveLength(1);
    });

    it("a releitura vazia diz que as alterações foram descartadas", async () => {
      const user = await discardUnread();
      device.logoutWorkspaces.mockReturnValue(holding(0));
      await user.click(screen.getByRole("button", RETRY));

      await screen.findByText(DISCARD_DONE_TEXT);
      expect(screen.queryByRole("alert")).toBeNull();
    });

    it("a releitura com restantes diz quantas ficaram", async () => {
      const user = await discardUnread();
      device.logoutWorkspaces.mockReturnValue(holding(1));
      await user.click(screen.getByRole("button", RETRY));

      await screen.findByText(leftText(1));
      expect(screen.queryByText(DISCARD_UNREAD_TEXT)).toBeNull();
    });
  });

  it("sem tentar de novo, a fila vazia lida de saída esconde o bloco", async () => {
    device.logoutWorkspaces.mockReturnValue(holding(0));
    render(<ClosedQueueSection store={STORE} />);
    await waitFor(() => expect(device.logoutWorkspaces).toHaveBeenCalled());
    await waitFor(() =>
      expect(screen.queryByText(QUEUE_CHECKING_TEXT)).toBeNull()
    );
    expect(
      screen.queryByRole("heading", { name: QUEUE_SECTION_TITLE })
    ).toBeNull();
  });
});

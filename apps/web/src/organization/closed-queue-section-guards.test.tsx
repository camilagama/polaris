// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NoSessionForDiscardError } from "../offline/runtime/offline-runtime";
import {
  type ClosedQueue,
  DISCARD_BACK,
  DISCARD_BUTTON,
  DISCARD_CONFIRM,
  DISCARD_NO_SESSION_TEXT,
  DISCARD_SENDING,
  DISCARD_UNREAD_TEXT,
  discardBody,
  emptyKinds,
  leftText,
  QUEUE_SECTION_TITLE,
} from "./closed-queue-model";
import { ClosedQueueSection } from "./closed-queue-section";
import type { ClosedStore } from "./closed-store-model";
import { QUEUE_CHECKING_TEXT } from "./closure-model";

const device = vi.hoisted(() => {
  const discard = vi.fn();
  return {
    discard,
    read: vi.fn(),
    runtime: {
      discardClosedQueue: discard,
      logoutWorkspaces: () => Promise.resolve([]),
    },
  };
});

vi.mock("../offline/runtime/runtime-context", () => ({
  useOfflineRuntime: () => device.runtime,
  useRuntimeSnapshot: () => null,
}));
vi.mock("./use-device-queue", () => ({
  readClosedQueueOnDisk: device.read,
}));

const STORE: ClosedStore = {
  canRecover: false,
  deletableFrom: "2026-12-20T15:00:00.000Z",
  deletionDate: "2026-12-27",
  exportOpenUntil: "2026-12-27T15:00:00.000Z",
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  phase: "closed",
  recoverUntil: "2026-12-06T15:00:00.000Z",
  renewal: null,
  requestedAt: "2026-11-20T15:00:00.000Z",
  timezone: "America/Sao_Paulo",
};
const RETRY = { name: "Tentar novamente" };

const salesKinds = (sales: number) => ({ ...emptyKinds(), sales });
const queueOf = (pending: number): ClosedQueue => ({
  counts: { pending, rejected: 0, sending: 0 },
  kind: "counted",
  kinds: salesKinds(pending),
});
const UNREADABLE: ClosedQueue = { kind: "unreadable" };

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const titleOf = () =>
  screen.getByRole("heading", { name: QUEUE_SECTION_TITLE });

beforeEach(() => {
  device.discard.mockReset();
  device.discard.mockResolvedValue(undefined);
  device.read.mockReset();
});

afterEach(cleanup);

async function openDiscard(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("button", { name: DISCARD_BUTTON }));
  return await screen.findByRole("dialog");
}

async function confirmDiscard(user: ReturnType<typeof userEvent.setup>) {
  const dialog = await openDiscard(user);
  await user.click(
    within(dialog).getByRole("button", { name: DISCARD_CONFIRM })
  );
}

const dialogGone = () =>
  waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

async function mountWithPendingDiscard() {
  const answer = deferred<void>();
  device.read.mockResolvedValue(queueOf(2));
  device.discard.mockReturnValue(answer.promise);
  const user = userEvent.setup();
  render(<ClosedQueueSection store={STORE} />);
  await confirmDiscard(user);
  return { answer, dialog: screen.getByRole("dialog"), user };
}

describe("Neste aparelho: enquanto lê e descarta", () => {
  it("enquanto a fila é lida o bloco diz que está conferindo", () => {
    device.read.mockReturnValue(new Promise(() => undefined));
    render(<ClosedQueueSection store={STORE} />);

    expect(titleOf()).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe(QUEUE_CHECKING_TEXT);
  });

  it("o diálogo diz o que será descartado, com as vendas", async () => {
    device.read.mockResolvedValue(queueOf(2));
    const user = userEvent.setup();
    render(<ClosedQueueSection store={STORE} />);
    const dialog = await openDiscard(user);

    expect(within(dialog).getByText(discardBody(salesKinds(2)))).toBeTruthy();
  });

  it("dois toques antes de a tela mudar descartam uma vez só", async () => {
    device.read.mockResolvedValue(queueOf(2));
    device.discard.mockReturnValue(new Promise(() => undefined));
    const user = userEvent.setup();
    render(<ClosedQueueSection store={STORE} />);
    const dialog = await openDiscard(user);
    const confirm = within(dialog).getByRole("button", {
      name: DISCARD_CONFIRM,
    });

    act(() => {
      fireEvent.click(confirm);
      fireEvent.click(confirm);
    });

    expect(device.discard).toHaveBeenCalledTimes(1);
  });

  it("durante o descarte o botão diz Descartando e um segundo toque não fecha o diálogo", async () => {
    const { dialog, user } = await mountWithPendingDiscard();
    const sending = within(dialog).getByRole("button", {
      name: DISCARD_SENDING,
    });
    expect(sending.getAttribute("aria-disabled")).toBe("true");

    await user.click(sending);
    await act(async () => {
      await Promise.resolve();
    });

    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(device.discard).toHaveBeenCalledTimes(1);
  });

  it("durante o descarte, Manter alterações não fecha o diálogo", async () => {
    const { dialog, user } = await mountWithPendingDiscard();

    await user.click(
      within(dialog).getByRole("button", { name: DISCARD_BACK })
    );

    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("durante o descarte, Esc não fecha o diálogo", async () => {
    const { user } = await mountWithPendingDiscard();

    await user.keyboard("{Escape}");

    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("um toque fora do diálogo não o fecha", async () => {
    device.read.mockResolvedValue(queueOf(2));
    const user = userEvent.setup();
    render(<ClosedQueueSection store={STORE} />);
    await openDiscard(user);

    await user.click(
      document.querySelector('[data-slot="dialog-overlay"]') as HTMLElement
    );

    expect(screen.getByRole("dialog")).toBeTruthy();
  });
});

describe("Neste aparelho: depois do descarte", () => {
  async function mountAndDiscard(failure?: Error) {
    device.read.mockResolvedValue(queueOf(2));
    if (failure) {
      device.discard.mockRejectedValueOnce(failure);
    }
    const user = userEvent.setup();
    render(<ClosedQueueSection store={STORE} />);
    await confirmDiscard(user);
    await dialogGone();
    return user;
  }

  it("sem conta confirmada, o descarte pode ser tentado de novo", async () => {
    const user = await mountAndDiscard(new NoSessionForDiscardError());
    await screen.findByText(DISCARD_NO_SESSION_TEXT);

    const dialog = await openDiscard(user);
    await user.click(
      within(dialog).getByRole("button", { name: DISCARD_CONFIRM })
    );

    await waitFor(() => expect(device.discard).toHaveBeenCalledTimes(2));
  });

  it("com alterações que sobraram, o diálogo reabre pronto para descartar", async () => {
    const user = await mountAndDiscard();
    await screen.findByText(leftText(2));

    const dialog = await openDiscard(user);

    expect(
      within(dialog).getByRole("button", { name: DISCARD_CONFIRM })
    ).toBeTruthy();
    expect(
      within(dialog).queryByRole("button", { name: DISCARD_SENDING })
    ).toBeNull();
  });

  it("sem conta confirmada, o diálogo reabre pronto para descartar", async () => {
    const user = await mountAndDiscard(new NoSessionForDiscardError());

    const dialog = await openDiscard(user);

    expect(
      within(dialog).getByRole("button", { name: DISCARD_CONFIRM })
    ).toBeTruthy();
    expect(
      within(dialog).queryByRole("button", { name: DISCARD_SENDING })
    ).toBeNull();
  });

  it("quando não dá para conferir o que ficou, o foco vai ao título do bloco", async () => {
    device.read.mockResolvedValueOnce(queueOf(2)).mockResolvedValue(UNREADABLE);
    const user = userEvent.setup();
    render(<ClosedQueueSection store={STORE} />);
    await confirmDiscard(user);
    await screen.findByText(DISCARD_UNREAD_TEXT);
    await dialogGone();

    await waitFor(() => expect(document.activeElement).toBe(titleOf()));
  });

  it("depois de uma releitura que deu certo, o descarte ainda leva o foco ao título", async () => {
    device.read
      .mockResolvedValueOnce(UNREADABLE)
      .mockResolvedValueOnce(queueOf(2))
      .mockResolvedValue(queueOf(0));
    const user = userEvent.setup();
    render(<ClosedQueueSection store={STORE} />);
    await user.click(await screen.findByRole("button", RETRY));
    await confirmDiscard(user);
    await dialogGone();

    await waitFor(() => expect(document.activeElement).toBe(titleOf()));
  });
});

describe("Neste aparelho: tentar ler de novo", () => {
  it("depois de uma releitura que falhou, a próxima ainda lê", async () => {
    device.read
      .mockResolvedValueOnce(UNREADABLE)
      .mockResolvedValueOnce(UNREADABLE)
      .mockResolvedValue(queueOf(2));
    const user = userEvent.setup();
    render(<ClosedQueueSection store={STORE} />);
    const button = await screen.findByRole("button", RETRY);
    await user.click(button);
    await waitFor(() =>
      expect(button.getAttribute("aria-disabled")).toBeNull()
    );

    await user.click(button);

    expect(
      await screen.findByRole("button", { name: DISCARD_BUTTON })
    ).toBeTruthy();
  });

  it("a releitura que falha não leva ao título quem saiu do botão", async () => {
    const second = deferred<ClosedQueue>();
    device.read
      .mockResolvedValueOnce(UNREADABLE)
      .mockReturnValue(second.promise);
    const user = userEvent.setup();
    render(<ClosedQueueSection store={STORE} />);
    const button = await screen.findByRole("button", RETRY);
    await user.click(button);
    act(() => button.blur());

    await act(async () => {
      second.resolve(UNREADABLE);
      await second.promise;
    });

    await waitFor(() =>
      expect(button.getAttribute("aria-disabled")).toBeNull()
    );
    expect(document.activeElement).not.toBe(titleOf());
  });
});

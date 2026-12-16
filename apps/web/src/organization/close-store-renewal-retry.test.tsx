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
import { CloseStoreSection } from "./close-store-section";
import {
  BILLING_ON_TEXT,
  CLOSE_BACK_BUTTON,
  CLOSE_CONFIRM_BUTTON,
  CLOSE_OPEN_BUTTON,
  closeDialogTitle,
  confirmationLabel,
  type QueueState,
} from "./closure-model";

const server = vi.hoisted(() => ({
  closureFacts: vi.fn(),
  requestClosure: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    organization: {
      closureFacts: server.closureFacts,
      requestClosure: server.requestClosure,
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
    useConnectionOnline: () => true,
  };
});
vi.mock("./use-device-queue", () => ({
  useDeviceQueue: (): QueueState => ({
    counts: { pending: 0, rejected: 0, sending: 0 },
    kind: "counted",
  }),
}));
vi.mock("../lib/current-organization", () => ({
  useCurrentOrganization: () => ({
    billingSelfService: true,
    organization: { name: "Loja da Ana" },
    organizationId: "org-1",
  }),
}));

const STORE_NAME = "Loja da Ana";
const TITLE = { name: closeDialogTitle(STORE_NAME) };
const PASSING = new ORPCError("SERVICE_UNAVAILABLE");
const REFUSAL = new ORPCError("FORBIDDEN");

async function pass(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

async function openDialog() {
  render(<CloseStoreSection />);
  fireEvent.click(screen.getByRole("button", { name: CLOSE_OPEN_BUTTON }));
  await pass(0);
  return screen.getByRole("dialog", TITLE);
}

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse("2026-12-15T15:00:00.000Z") });
  server.closureFacts.mockReset();
  server.requestClosure.mockReset();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("CloseStoreSection: a pergunta sobre a renovação tenta de novo", () => {
  it("lê outra vez depois de uma falha passageira e a linha da cobrança some", async () => {
    server.closureFacts
      .mockRejectedValueOnce(PASSING)
      .mockResolvedValue({ renewal: "none" });

    const dialog = await openDialog();
    expect(server.closureFacts).toHaveBeenCalledTimes(1);
    expect(within(dialog).getByText(BILLING_ON_TEXT)).toBeTruthy();

    await pass(2000);

    expect(server.closureFacts).toHaveBeenCalledTimes(2);
    expect(server.closureFacts).toHaveBeenLastCalledWith(
      { organizationId: "org-1" },
      { signal: expect.any(AbortSignal) }
    );
    expect(within(dialog).queryByText(BILLING_ON_TEXT)).toBeNull();
  });

  it("três falhas deixam a linha, depois de exatamente três chamadas", async () => {
    server.closureFacts.mockRejectedValue(PASSING);

    const dialog = await openDialog();
    await pass(2000);
    await pass(5000);

    expect(server.closureFacts).toHaveBeenCalledTimes(3);
    expect(within(dialog).getByText(BILLING_ON_TEXT)).toBeTruthy();
    await pass(20_000);
    expect(server.closureFacts).toHaveBeenCalledTimes(3);
  });

  it("uma recusa é uma chamada só e a linha fica", async () => {
    server.closureFacts.mockRejectedValue(REFUSAL);

    const dialog = await openDialog();
    await pass(20_000);

    expect(server.closureFacts).toHaveBeenCalledTimes(1);
    expect(within(dialog).getByText(BILLING_ON_TEXT)).toBeTruthy();
  });

  it("fechar o diálogo durante a espera não faz nenhuma chamada a mais", async () => {
    server.closureFacts.mockRejectedValue(PASSING);

    const dialog = await openDialog();
    expect(server.closureFacts).toHaveBeenCalledTimes(1);

    fireEvent.click(
      within(dialog).getByRole("button", { name: CLOSE_BACK_BUTTON })
    );
    await pass(20_000);

    expect(screen.queryByRole("dialog", TITLE)).toBeNull();
    expect(server.closureFacts).toHaveBeenCalledTimes(1);
  });

  it("fechar o diálogo com a leitura em voo aborta o signal dela", async () => {
    const signals: AbortSignal[] = [];
    server.closureFacts.mockImplementation(
      (_input: unknown, options: { signal: AbortSignal }) => {
        signals.push(options.signal);
        return new Promise(() => undefined);
      }
    );

    const dialog = await openDialog();
    expect(signals).toHaveLength(1);
    expect(signals[0]?.aborted).toBe(false);

    fireEvent.click(
      within(dialog).getByRole("button", { name: CLOSE_BACK_BUTTON })
    );
    await pass(300);

    expect(signals[0]?.aborted).toBe(true);
    expect(server.closureFacts).toHaveBeenCalledTimes(1);
  });

  it("durante as tentativas o botão de encerrar segue as regras de hoje", async () => {
    server.closureFacts.mockRejectedValue(PASSING);

    const dialog = await openDialog();
    const confirm = within(dialog).getByRole("button", {
      name: CLOSE_CONFIRM_BUTTON,
    });
    expect(confirm.getAttribute("aria-disabled")).toBe("true");

    fireEvent.change(
      within(dialog).getByLabelText(confirmationLabel(STORE_NAME)),
      { target: { value: STORE_NAME } }
    );
    expect(server.closureFacts).toHaveBeenCalledTimes(1);
    expect(confirm.getAttribute("aria-disabled")).toBeNull();
    expect(confirm.hasAttribute("disabled")).toBe(false);
  });
});

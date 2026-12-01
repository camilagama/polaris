// @vitest-environment happy-dom
import {
  act,
  cleanup,
  render,
  renderHook,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closedStorePath } from "../lib/closed-store-path";
import {
  clearOrganizationsClosedHere,
  markOrganizationClosed,
} from "../lib/organization-closed";
import {
  type ClosedStore,
  DEVICE_CLOSED_LINK,
  deviceClosedText,
} from "../organization/closed-store-model";
import { ClosedStoreNotice, useClosedStoreHere } from "./closed-store-notice";

interface FakeSnapshot {
  organizationClosed: boolean;
  reason?: string;
}

const mocks = vi.hoisted(() => ({
  clearOrganizationsCache: vi.fn(),
  clearPaymentProfileCaches: vi.fn(),
  clearPeriodSummaryCaches: vi.fn(),
  closedStatus: vi.fn(),
  rememberClosedStore: vi.fn(),
  runtime: {
    dropClosedCopy: vi.fn(),
    getSnapshot: vi.fn(),
  },
  state: {
    runtime: null as unknown,
    snapshot: null as unknown,
  },
}));

vi.mock("../offline/runtime/runtime-context", () => ({
  useOfflineRuntime: () => mocks.state.runtime,
  useRuntimeSnapshot: () => mocks.state.snapshot,
}));
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    organization: {
      closedStatus: (input: unknown) => mocks.closedStatus(input),
    },
  },
}));
vi.mock("../lib/current-organization-model", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("../lib/current-organization-model")
  >()),
  clearOrganizationsCache: mocks.clearOrganizationsCache,
}));
vi.mock("../lib/payment-profile-cache", () => ({
  clearPaymentProfileCaches: mocks.clearPaymentProfileCaches,
}));
vi.mock("../lib/period-summary-cache", () => ({
  clearPeriodSummaryCaches: mocks.clearPeriodSummaryCaches,
}));
vi.mock("../organization/closed-stores-memory", () => ({
  rememberClosedStore: mocks.rememberClosedStore,
}));

const closedStore = (id: string, requestedAt: string): ClosedStore => ({
  canRecover: true,
  deletableFrom: "2027-01-10T12:00:00.000Z",
  deletionDate: "2027-01-10T12:00:00.000Z",
  exportOpenUntil: "2027-01-10T12:00:00.000Z",
  id,
  name: `Loja ${id}`,
  phase: "closed",
  recoverUntil: "2026-12-20T12:00:00.000Z",
  renewal: null,
  requestedAt,
  timezone: "America/Sao_Paulo",
});

const lojaA = closedStore("org-1", "2026-11-20T15:00:00.000Z");
const lojaB = closedStore("org-2", "2026-11-25T15:00:00.000Z");

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, reject, resolve };
}

const paragraph = () =>
  document.querySelector('[role="alert"] p')?.textContent ?? null;
const link = () => document.querySelector('[role="alert"] a');

beforeEach(() => {
  mocks.state.runtime = null;
  mocks.state.snapshot = null;
  mocks.closedStatus.mockReset().mockReturnValue(new Promise(() => undefined));
  mocks.runtime.dropClosedCopy
    .mockReset()
    .mockReturnValue(new Promise(() => undefined));
  mocks.runtime.getSnapshot.mockReset();
  for (const fn of [
    mocks.clearOrganizationsCache,
    mocks.clearPaymentProfileCaches,
    mocks.clearPeriodSummaryCaches,
    mocks.rememberClosedStore,
  ]) {
    fn.mockReset();
  }
});

afterEach(() => {
  cleanup();
  clearOrganizationsClosedHere();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe("ClosedStoreNotice", () => {
  it("sem runtime o aviso toma o lugar da página e já diz que nada ficou na cópia", () => {
    render(<ClosedStoreNotice organizationId="org-1" />);

    const alert = document.querySelector('[role="alert"]');
    expect(alert?.getAttribute("data-notice")).toBe("organization-closed");
    expect(paragraph()).toBe(deviceClosedText(null, true, null));
  });

  it("a cópia só aparece como apagada depois de o aparelho confirmar", async () => {
    mocks.state.runtime = mocks.runtime;
    const drop = deferred<void>();
    mocks.runtime.dropClosedCopy.mockReturnValue(drop.promise);
    mocks.runtime.getSnapshot.mockReturnValue({
      organizationClosed: true,
      reason: "x",
    } satisfies FakeSnapshot);

    render(<ClosedStoreNotice organizationId="org-1" />);

    expect(mocks.runtime.dropClosedCopy).toHaveBeenCalledTimes(1);
    expect(mocks.runtime.dropClosedCopy).toHaveBeenCalledWith("org-1");
    expect(paragraph()).toBe(deviceClosedText(null, false, null));

    await act(async () => {
      drop.resolve();
      await drop.promise;
    });

    await waitFor(() =>
      expect(paragraph()).toBe(deviceClosedText(null, true, null))
    );
  });

  it.each<[string, FakeSnapshot]>([
    [
      "a limpeza falhou (purge_failed)",
      { organizationClosed: true, reason: "purge_failed" },
    ],
    [
      "o retrato não diz loja encerrada",
      { organizationClosed: false, reason: "x" },
    ],
  ])(
    "com o aparelho confirmando mas %s, o texto continua o de cópia mantida",
    async (_name, snapshot) => {
      mocks.state.runtime = mocks.runtime;
      mocks.runtime.dropClosedCopy.mockResolvedValue(undefined);
      mocks.runtime.getSnapshot.mockReturnValue(snapshot);

      render(<ClosedStoreNotice organizationId="org-1" />);

      await waitFor(() => expect(mocks.runtime.getSnapshot).toHaveBeenCalled());
      await act(async () => undefined);
      expect(paragraph()).toBe(deviceClosedText(null, false, null));
    }
  );

  it("se o aparelho não consegue apagar a cópia, nada estoura e o texto fica o de cópia mantida", async () => {
    mocks.state.runtime = mocks.runtime;
    const drop = deferred<void>();
    mocks.runtime.dropClosedCopy.mockReturnValue(drop.promise);

    render(<ClosedStoreNotice organizationId="org-1" />);

    await act(async () => {
      drop.reject(new Error("falhou"));
      await drop.promise.catch(() => undefined);
    });
    expect(mocks.runtime.getSnapshot).not.toHaveBeenCalled();
    expect(paragraph()).toBe(deviceClosedText(null, false, null));
  });

  it("ao abrir, limpa os três caches da loja uma vez cada", () => {
    render(<ClosedStoreNotice organizationId="org-1" />);

    for (const clear of [
      mocks.clearOrganizationsCache,
      mocks.clearPaymentProfileCaches,
      mocks.clearPeriodSummaryCaches,
    ]) {
      expect(clear).toHaveBeenCalledTimes(1);
      expect(clear).toHaveBeenCalledWith(window.localStorage);
    }
  });

  it("o dono vê a data e o link da loja encerrada, e a loja fica lembrada para a próxima abertura", async () => {
    mocks.closedStatus.mockResolvedValue({ organization: lojaA });

    render(<ClosedStoreNotice organizationId="org-1" />);

    await waitFor(() =>
      expect(paragraph()).toBe(deviceClosedText(lojaA, true, null))
    );
    expect(mocks.closedStatus).toHaveBeenCalledTimes(1);
    expect(mocks.closedStatus).toHaveBeenCalledWith({
      organizationId: "org-1",
    });
    expect(mocks.rememberClosedStore).toHaveBeenCalledTimes(1);
    expect(mocks.rememberClosedStore).toHaveBeenCalledWith(
      window.localStorage,
      "org-1",
      lojaA
    );
    expect(link()?.textContent).toBe(DEVICE_CLOSED_LINK);
    expect(link()?.getAttribute("href")).toBe(
      closedStorePath({ storeId: lojaA.id })
    );
  });

  it("quem não é o dono não vê link nem data", async () => {
    const status = deferred<{ organization: ClosedStore }>();
    mocks.closedStatus.mockReturnValue(status.promise);

    render(<ClosedStoreNotice organizationId="org-1" />);

    expect(mocks.closedStatus).toHaveBeenCalledTimes(1);
    await act(async () => {
      status.reject(new Error("FORBIDDEN"));
      await status.promise.catch(() => undefined);
    });
    expect(link()).toBeNull();
    expect(paragraph()).toBe(deviceClosedText(null, true, null));
    expect(mocks.rememberClosedStore).not.toHaveBeenCalled();
  });

  it("o foco vai ao aviso sem rolar a página", () => {
    const focus = vi.spyOn(HTMLElement.prototype, "focus");

    render(<ClosedStoreNotice organizationId="org-1" />);

    const alert = document.querySelector('[role="alert"]');
    expect(document.activeElement).toBe(alert);
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
  });

  it("o aviso não rouba o foco de quem está digitando", () => {
    const input = document.createElement("input");
    document.body.append(input);
    input.focus();
    expect(document.activeElement).toBe(input);

    render(<ClosedStoreNotice organizationId="org-1" />);

    expect(document.activeElement).toBe(input);
  });

  it("ao trocar de loja pede de novo, e a resposta tardia da loja anterior não sobrescreve a atual", async () => {
    mocks.state.runtime = mocks.runtime;
    mocks.runtime.dropClosedCopy.mockResolvedValue(undefined);
    mocks.runtime.getSnapshot.mockReturnValue({
      organizationClosed: true,
      reason: "x",
    } satisfies FakeSnapshot);
    const first = deferred<{ organization: ClosedStore }>();
    const second = deferred<{ organization: ClosedStore }>();
    mocks.closedStatus
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);

    const { rerender } = render(<ClosedStoreNotice organizationId="org-1" />);
    rerender(<ClosedStoreNotice organizationId="org-2" />);

    expect(mocks.runtime.dropClosedCopy).toHaveBeenNthCalledWith(1, "org-1");
    expect(mocks.runtime.dropClosedCopy).toHaveBeenNthCalledWith(2, "org-2");
    expect(mocks.closedStatus).toHaveBeenNthCalledWith(1, {
      organizationId: "org-1",
    });
    expect(mocks.closedStatus).toHaveBeenNthCalledWith(2, {
      organizationId: "org-2",
    });

    await act(async () => {
      second.resolve({ organization: lojaB });
      await second.promise;
    });
    await waitFor(() =>
      expect(paragraph()).toBe(deviceClosedText(lojaB, true, null))
    );

    await act(async () => {
      first.resolve({ organization: lojaA });
      await first.promise;
    });

    expect(paragraph()).toBe(deviceClosedText(lojaB, true, null));
    expect(link()?.getAttribute("href")).toBe(
      closedStorePath({ storeId: lojaB.id })
    );
  });

  it("a confirmação tardia da loja anterior não troca o texto da cópia da loja atual", async () => {
    mocks.state.runtime = mocks.runtime;
    const firstDrop = deferred<void>();
    const secondDrop = deferred<void>();
    mocks.runtime.dropClosedCopy
      .mockReturnValueOnce(firstDrop.promise)
      .mockReturnValueOnce(secondDrop.promise);
    mocks.runtime.getSnapshot
      .mockReturnValueOnce({
        organizationClosed: true,
        reason: "x",
      } satisfies FakeSnapshot)
      .mockReturnValueOnce({
        organizationClosed: false,
        reason: "x",
      } satisfies FakeSnapshot);

    const { rerender } = render(<ClosedStoreNotice organizationId="org-1" />);
    rerender(<ClosedStoreNotice organizationId="org-2" />);

    await act(async () => {
      secondDrop.resolve();
      await secondDrop.promise;
    });
    await waitFor(() =>
      expect(paragraph()).toBe(deviceClosedText(null, true, null))
    );

    await act(async () => {
      firstDrop.resolve();
      await firstDrop.promise;
    });

    expect(mocks.runtime.getSnapshot).toHaveBeenCalledTimes(2);
    expect(paragraph()).toBe(deviceClosedText(null, true, null));
  });
});

describe("useClosedStoreHere", () => {
  it("sem loja marcada e sem aviso do runtime, não há loja encerrada aqui", () => {
    const { result } = renderHook(() => useClosedStoreHere("org-1"));

    expect(result.current).toBeNull();
  });

  it("uma loja marcada como encerrada por uma chamada da página é a que o aviso mostra", () => {
    const { result } = renderHook(() => useClosedStoreHere("org-1"));

    act(() => markOrganizationClosed("org-1"));

    expect(result.current).toBe("org-1");
  });

  it("o retrato do runtime que diz loja encerrada vale para a loja aberta agora", () => {
    mocks.state.snapshot = { organizationClosed: true };

    const { result } = renderHook(() => useClosedStoreHere("org-2"));

    expect(result.current).toBe("org-2");
  });
});

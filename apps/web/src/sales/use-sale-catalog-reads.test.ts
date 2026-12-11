// @vitest-environment happy-dom
import type {
  InventoryBalanceEntryReadModel,
  PaymentProfileReadModel,
} from "@polaris/contracts";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LocalWorkspace } from "../offline/runtime/use-local-workspace";
import { useSaleCatalog } from "./use-sale-catalog";

const shared = vi.hoisted(() => ({
  offlineEnabled: true,
  signingOut: false,
  storage: { name: "browser-storage" },
}));

const profileList = vi.fn();
const listBalances = vi.fn();
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    inventory: { listBalances: (input: unknown) => listBalances(input) },
    paymentProfile: { list: (input: unknown) => profileList(input) },
  },
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: <T>(read: () => Promise<T>) => read(),
}));
vi.mock("../lib/media-thumbs-flag", () => ({
  useMediaThumbsEnabled: () => false,
}));
vi.mock("../lib/current-organization-model", () => ({
  browserStorage: () => shared.storage,
}));
vi.mock("../lib/sign-out", () => ({ isSigningOut: () => shared.signingOut }));
vi.mock("../offline/runtime/enabled", () => ({
  get OFFLINE_RUNTIME_ENABLED() {
    return shared.offlineEnabled;
  },
}));

const readCache = vi.fn();
const writeCache = vi.fn();
vi.mock("../lib/payment-profile-cache", () => ({
  readPaymentProfileCache: (...args: unknown[]) => readCache(...args),
  writePaymentProfileCache: (...args: unknown[]) => writeCache(...args),
}));

/** The device's copy, already folded into entries: what `readLocalCatalog` hands over is what the hook shows. */
const readRows = vi.fn();
vi.mock("../offline/local-stock-entries", () => ({
  filterLocalStockEntries: (
    entries: readonly InventoryBalanceEntryReadModel[],
    filter: { variantIds: readonly string[] }
  ) => ({
    entries: entries.filter(({ variantId }) =>
      filter.variantIds.includes(variantId)
    ),
    more: false,
  }),
  localStockEntries: (rows: unknown) => rows,
  readLocalCatalog: (writer: unknown, outbox: unknown) =>
    readRows(writer, outbox),
}));

const ORGANIZATION_ID = "org";
const onProfilesLoaded = vi.fn();

/** One object for every render: the hook reads again whenever the workspace changes. */
const device = {
  stores: { outbox: { name: "outbox" }, writer: { name: "writer" } },
} as unknown as LocalWorkspace;

const profile = (id: string) => ({ id }) as unknown as PaymentProfileReadModel;

function entry(
  variantId: string,
  quantity: number
): InventoryBalanceEntryReadModel {
  return {
    movingAverageCost: null,
    quantity,
    variantId,
    version: 1,
  } as unknown as InventoryBalanceEntryReadModel;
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

function renderCatalog(local: LocalWorkspace | null = null) {
  return renderHook(
    (props: { local: LocalWorkspace | null }) =>
      useSaleCatalog(ORGANIZATION_ID, onProfilesLoaded, props.local),
    { initialProps: { local } }
  );
}

const profileIds = (
  load: ReturnType<typeof renderCatalog>["result"]["current"]["profiles"]
) => (load.status === "ready" ? load.value.map(({ id }) => id) : load.status);

const quantityOf = (
  result: ReturnType<typeof renderCatalog>["result"],
  variantId: string
) => {
  const balance = result.current.stock[variantId];
  return balance?.status === "ready" ? balance.value.quantity : balance;
};

afterEach(cleanup);

beforeEach(() => {
  shared.offlineEnabled = true;
  shared.signingOut = false;
  for (const mock of [
    profileList,
    listBalances,
    readCache,
    writeCache,
    readRows,
    onProfilesLoaded,
  ]) {
    mock.mockReset();
  }
  profileList.mockResolvedValue({ profiles: [profile("pix")] });
  readCache.mockReturnValue([profile("cached")]);
  readRows.mockResolvedValue([]);
});

describe("useSaleCatalog: as formas de receber", () => {
  it("online reads the active profiles from the server, hands them to the sale and keeps a copy for the next time offline", async () => {
    const { result } = renderCatalog();
    await waitFor(() =>
      expect(profileIds(result.current.profiles)).toEqual(["pix"])
    );

    expect(profileList).toHaveBeenCalledWith({
      organizationId: ORGANIZATION_ID,
      status: "active",
    });
    expect(onProfilesLoaded).toHaveBeenCalledTimes(1);
    expect(onProfilesLoaded).toHaveBeenCalledWith([profile("pix")]);
    expect(writeCache).toHaveBeenCalledWith(shared.storage, ORGANIZATION_ID, [
      profile("pix"),
    ]);
    expect(readCache).not.toHaveBeenCalled();
  });

  it("does not keep a copy of the profiles while signing out, but still hands them to the sale", async () => {
    shared.signingOut = true;
    const { result } = renderCatalog();
    await waitFor(() =>
      expect(profileIds(result.current.profiles)).toEqual(["pix"])
    );

    expect(onProfilesLoaded).toHaveBeenCalledWith([profile("pix")]);
    expect(writeCache).not.toHaveBeenCalled();
  });

  it("does not keep a copy of the profiles while the offline runtime is off", async () => {
    shared.offlineEnabled = false;
    const { result } = renderCatalog();
    await waitFor(() =>
      expect(profileIds(result.current.profiles)).toEqual(["pix"])
    );

    expect(onProfilesLoaded).toHaveBeenCalledWith([profile("pix")]);
    expect(writeCache).not.toHaveBeenCalled();
  });

  it("with the device's copy asks no server: the profiles are the ones of the last connection", async () => {
    const { result } = renderCatalog(device);
    await waitFor(() =>
      expect(profileIds(result.current.profiles)).toEqual(["cached"])
    );

    expect(readCache).toHaveBeenCalledWith(shared.storage, ORGANIZATION_ID);
    expect(onProfilesLoaded).toHaveBeenCalledWith([profile("cached")]);
    expect(profileList).not.toHaveBeenCalled();
    expect(writeCache).not.toHaveBeenCalled();
  });

  it("keeps the profiles on the screen while they are read again", async () => {
    const { result } = renderCatalog();
    await waitFor(() =>
      expect(profileIds(result.current.profiles)).toEqual(["pix"])
    );

    const again = deferred<{ profiles: PaymentProfileReadModel[] }>();
    profileList.mockReturnValueOnce(again.promise);
    act(() => result.current.refresh([]));

    expect(profileIds(result.current.profiles)).toEqual(["pix"]);
    await act(async () => again.resolve({ profiles: [profile("card")] }));
    await waitFor(() =>
      expect(profileIds(result.current.profiles)).toEqual(["card"])
    );
  });

  it("an older answer never replaces a newer one", async () => {
    const first = deferred<{ profiles: PaymentProfileReadModel[] }>();
    profileList.mockReturnValueOnce(first.promise);
    const { result } = renderCatalog();

    profileList.mockResolvedValueOnce({ profiles: [profile("newer")] });
    act(() => result.current.refresh([]));
    await waitFor(() =>
      expect(profileIds(result.current.profiles)).toEqual(["newer"])
    );

    await act(async () => first.resolve({ profiles: [profile("older")] }));

    expect(profileIds(result.current.profiles)).toEqual(["newer"]);
    expect(onProfilesLoaded).toHaveBeenCalledTimes(1);
    expect(onProfilesLoaded).toHaveBeenCalledWith([profile("newer")]);
    expect(writeCache).toHaveBeenCalledTimes(1);
  });

  it("an older failure never replaces a newer answer", async () => {
    const first = deferred<{ profiles: PaymentProfileReadModel[] }>();
    profileList.mockReturnValueOnce(first.promise);
    const { result } = renderCatalog();

    profileList.mockResolvedValueOnce({ profiles: [profile("newer")] });
    act(() => result.current.refresh([]));
    await waitFor(() =>
      expect(profileIds(result.current.profiles)).toEqual(["newer"])
    );

    await act(async () => first.reject(new Error("sem conexão")));

    expect(profileIds(result.current.profiles)).toEqual(["newer"]);
  });
});

describe("useSaleCatalog: os saldos do servidor", () => {
  it("refresh shows the lines as loading, then the balances the server answered", async () => {
    const answer = deferred<{ entries: InventoryBalanceEntryReadModel[] }>();
    listBalances.mockReturnValueOnce(answer.promise);
    const { result } = renderCatalog();

    act(() => result.current.refresh(["v-1"]));
    expect(result.current.stock["v-1"]).toEqual({ status: "loading" });

    await act(async () => answer.resolve({ entries: [entry("v-1", 6)] }));

    expect(quantityOf(result, "v-1")).toBe(6);
    expect(listBalances).toHaveBeenCalledTimes(1);
    expect(readRows).not.toHaveBeenCalled();
  });

  it("an older refresh of the lines never replaces a newer one", async () => {
    const first = deferred<{ entries: InventoryBalanceEntryReadModel[] }>();
    listBalances.mockReturnValueOnce(first.promise);
    const { result } = renderCatalog();
    act(() => result.current.refresh(["v-1"]));

    listBalances.mockResolvedValueOnce({ entries: [entry("v-1", 8)] });
    act(() => result.current.refresh(["v-1"]));
    await waitFor(() => expect(quantityOf(result, "v-1")).toBe(8));

    await act(async () => first.resolve({ entries: [entry("v-1", 1)] }));

    expect(quantityOf(result, "v-1")).toBe(8);
  });

  it("a refresh that fails puts the error on every line it asked for", async () => {
    listBalances.mockRejectedValueOnce(new Error("sem conexão"));
    const { result } = renderCatalog();

    act(() => result.current.refresh(["v-1", "v-2"]));
    await waitFor(() =>
      expect(result.current.stock["v-1"]?.status).toBe("error")
    );

    for (const variantId of ["v-1", "v-2"]) {
      expect(result.current.stock[variantId]).toEqual({
        message: "Não foi possível carregar o estoque. Tente novamente.",
        status: "error",
      });
    }
  });

  it("the failure of an older refresh never replaces the balances a newer one brought", async () => {
    const first = deferred<{ entries: InventoryBalanceEntryReadModel[] }>();
    listBalances.mockReturnValueOnce(first.promise);
    const { result } = renderCatalog();
    act(() => result.current.refresh(["v-1"]));

    listBalances.mockResolvedValueOnce({ entries: [entry("v-1", 8)] });
    act(() => result.current.refresh(["v-1"]));
    await waitFor(() => expect(quantityOf(result, "v-1")).toBe(8));

    await act(async () => first.reject(new Error("sem conexão")));

    expect(quantityOf(result, "v-1")).toBe(8);
  });

  it("a read of the device that fails ends the waiting of the lines a refresh left loading", async () => {
    listBalances.mockReturnValueOnce(new Promise(() => undefined));
    const { rerender, result } = renderCatalog();
    act(() => result.current.refresh(["v-1"]));
    expect(result.current.stock["v-1"]).toEqual({ status: "loading" });

    readRows.mockRejectedValue(new Error("disco cheio"));
    rerender({ local: device });
    let answer: unknown = "unset";
    await act(async () => {
      answer = await result.current.readLines(["v-1"]);
    });

    expect(answer).toBeNull();
    expect(result.current.stock["v-1"]).toEqual({
      message: "Não foi possível carregar o estoque. Tente novamente.",
      status: "error",
    });
  });
});

describe("useSaleCatalog: os saldos do aparelho", () => {
  it("refresh reads the device's copy, never the server, and a variant it does not hold says so", async () => {
    readRows.mockResolvedValue([entry("v-1", 4), entry("v-2", 0)]);
    const { result } = renderCatalog(device);

    act(() => result.current.refresh(["v-1", "v-2", "v-gone"]));
    await waitFor(() => expect(quantityOf(result, "v-1")).toBe(4));

    expect(readRows).toHaveBeenCalledWith(
      device.stores.writer,
      device.stores.outbox
    );
    expect(quantityOf(result, "v-2")).toBe(0);
    expect(result.current.stock["v-gone"]).toEqual({
      message:
        "Esta variante não aparece mais entre os produtos ativos. Troque a variante ou remova o item.",
      status: "error",
    });
    expect(listBalances).not.toHaveBeenCalled();
  });

  it("refresh says the device's stock could not be read, on every variant asked", async () => {
    readRows.mockRejectedValue(new Error("disco cheio"));
    const { result } = renderCatalog(device);

    act(() => result.current.refresh(["v-1", "v-2"]));
    await waitFor(() =>
      expect(result.current.stock["v-1"]?.status).toBe("error")
    );

    for (const variantId of ["v-1", "v-2"]) {
      expect(result.current.stock[variantId]).toEqual({
        message:
          "Não foi possível carregar o estoque do aparelho. Tente novamente.",
        status: "error",
      });
    }
  });

  it("an older read of the device never replaces a newer one", async () => {
    const first = deferred<InventoryBalanceEntryReadModel[]>();
    readRows.mockReturnValueOnce(first.promise);
    const { result } = renderCatalog(device);
    act(() => result.current.refresh(["v-1"]));

    readRows.mockResolvedValueOnce([entry("v-1", 7)]);
    act(() => result.current.refresh(["v-1"]));
    await waitFor(() => expect(quantityOf(result, "v-1")).toBe(7));

    await act(async () => first.resolve([entry("v-1", 1)]));

    expect(quantityOf(result, "v-1")).toBe(7);
  });

  it("readLines reads the device's copy, keeps the balances and returns null: the server judges the lines at the confirmation", async () => {
    readRows.mockResolvedValue([entry("v-1", 2)]);
    const { result } = renderCatalog(device);

    let answer: unknown = "unset";
    await act(async () => {
      answer = await result.current.readLines(["v-1"]);
    });

    expect(answer).toBeNull();
    expect(quantityOf(result, "v-1")).toBe(2);
    expect(listBalances).not.toHaveBeenCalled();
  });

  it("an older readLines of the device never replaces a newer one", async () => {
    const first = deferred<InventoryBalanceEntryReadModel[]>();
    readRows.mockReturnValueOnce(first.promise);
    const { result } = renderCatalog(device);

    let older: Promise<unknown> = Promise.resolve();
    act(() => {
      older = result.current.readLines(["v-1"]);
    });
    readRows.mockResolvedValueOnce([entry("v-1", 9)]);
    await act(async () => {
      await result.current.readLines(["v-1"]);
    });
    expect(quantityOf(result, "v-1")).toBe(9);

    await act(async () => {
      first.resolve([entry("v-1", 1)]);
      await older;
    });

    expect(quantityOf(result, "v-1")).toBe(9);
  });
});

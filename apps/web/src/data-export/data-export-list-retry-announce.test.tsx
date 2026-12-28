// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LIST_REFRESHING_TEXT } from "@/lib/list-refresh-text";
import { type DataExportCalls, DataExportCards } from "./data-export-cards";
import type { DataExportItem } from "./data-export-model";

const NOW = new Date("2026-11-20T15:00:00.000Z");
const REFUSAL_TEXT = "Não deu para ler as cópias.";

type List = readonly DataExportItem[];

const ITEM: DataExportItem = {
  errorCode: null,
  expiresAt: null,
  files: [],
  formats: ["json"],
  id: "export-1",
  requestedAt: new Date(NOW.getTime() - 60_000).toISOString(),
  status: "requested",
};

const calls = {
  list: vi.fn<DataExportCalls["list"]>(),
  listRefusal: () => REFUSAL_TEXT,
  request: vi.fn<DataExportCalls["request"]>(),
  requestRefusal: vi.fn<DataExportCalls["requestRefusal"]>(),
} satisfies DataExportCalls;

async function settle() {
  await act(async () => {
    await Promise.resolve();
  });
}

const fileHref = (id: string, ordinal: number) => `/files/${id}/${ordinal}`;

async function mount() {
  render(
    <DataExportCards
      calls={calls}
      fileHref={fileHref}
      online
      timeZone="America/Sao_Paulo"
    />
  );
  await settle();
}

const copies = () => screen.getByRole("region", { name: "Suas cópias" });
const alert = () => within(copies()).getByRole("alert");
const statuses = () => within(copies()).queryAllByRole("status");

/** Presses "Atualizar lista" and keeps the read in flight until the returned function fails it. */
async function refresh() {
  let fail: () => void = () => undefined;
  calls.list.mockReturnValueOnce(
    new Promise<List>((_, reject) => {
      fail = () => reject(new Error("sem rede"));
    })
  );
  fireEvent.click(
    within(copies()).getByRole("button", { name: "Atualizar lista" })
  );
  await settle();
  return async () => {
    fail();
    await settle();
  };
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  calls.list.mockReset();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Suas cópias: Atualizar lista depois de a primeira leitura falhar", () => {
  beforeEach(() => {
    calls.list.mockRejectedValueOnce(new Error("sem rede"));
  });

  it("diz a espera uma vez, num status, sem mudar o que se vê", async () => {
    await mount();
    expect(statuses()).toHaveLength(0);

    const fail = await refresh();

    expect(statuses().map((status) => status.textContent)).toEqual([
      LIST_REFRESHING_TEXT,
    ]);
    expect(statuses()[0]?.className).toContain("sr-only");
    expect(screen.getAllByText(LIST_REFRESHING_TEXT)).toHaveLength(1);
    expect(copies().querySelector('[data-slot="line-skeleton"]')).toBeNull();
    expect(alert().textContent).toBe(REFUSAL_TEXT);

    await fail();
    expect(statuses()).toHaveLength(0);
    expect(screen.queryByText(LIST_REFRESHING_TEXT)).toBeNull();
  });

  it("já tem a região viva na página, vazia, antes de a frase entrar nela", async () => {
    await mount();
    const region = copies().querySelector('[aria-live="polite"]');
    expect(region?.textContent).toBe("");

    await refresh();

    expect(statuses()[0]).toBe(region);
  });

  it("anuncia de novo a falha com a mesma frase, e não repete a antiga quando a releitura começa", async () => {
    await mount();
    const first = alert();

    const fail = await refresh();
    expect(alert()).toBe(first);
    await fail();

    expect(alert()).not.toBe(first);
    expect(first.isConnected).toBe(false);
    expect(alert().textContent).toBe(REFUSAL_TEXT);
  });
});

describe("Suas cópias: a releitura que falha com a lista na tela", () => {
  it("anuncia de novo cada falha seguida", async () => {
    calls.list.mockResolvedValueOnce([ITEM]);
    await mount();
    await (await refresh())();
    const first = alert();

    const fail = await refresh();
    expect(alert()).toBe(first);
    await fail();

    expect(alert()).not.toBe(first);
    expect(alert().textContent).toBe(REFUSAL_TEXT);
  });
});

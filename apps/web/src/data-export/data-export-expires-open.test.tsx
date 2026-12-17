// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type DataExportCalls,
  DataExportCards,
  type DataExportCardsProps,
} from "./data-export-cards";
import { type DataExportItem, EXPIRED_TEXT } from "./data-export-model";

const NOW = new Date("2026-11-20T15:00:00.000Z");
const MINUTE = 60_000;
const READY_TEXT = "Sua cópia está pronta.";
const DOWNLOAD_LINK = /^Baixar/;

function ready(id: string, expiresInMs: number): DataExportItem {
  return {
    errorCode: null,
    expiresAt: new Date(NOW.getTime() + expiresInMs).toISOString(),
    files: [{ name: `${id}.json`, ordinal: 1, sizeBytes: 2048 }],
    formats: ["json"],
    id,
    requestedAt: new Date(NOW.getTime() - 23 * 60 * MINUTE).toISOString(),
    status: "ready",
  };
}

const calls = {
  list: vi.fn<DataExportCalls["list"]>(),
  listRefusal: vi.fn((error: unknown) => `lista:${String(error)}`),
  request: vi.fn<DataExportCalls["request"]>(),
  requestRefusal: vi.fn<DataExportCalls["requestRefusal"]>(),
} satisfies DataExportCalls;

function props(): DataExportCardsProps {
  return {
    calls,
    fileHref: (id, ordinal) => `/files/${id}/${ordinal}`,
    online: true,
    timeZone: "America/Sao_Paulo",
  };
}

async function open(items: readonly DataExportItem[]) {
  calls.list.mockResolvedValue(items);
  render(<DataExportCards {...props()} />);
  await act(async () => {
    await Promise.resolve();
  });
}

function passTime(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

function links() {
  return screen.queryAllByRole("link", { name: DOWNLOAD_LINK });
}

function linkOf(id: string) {
  const found = links().find(
    (link) => link.getAttribute("href") === `/files/${id}/1`
  );
  if (!found) {
    throw new Error(`sem link da cópia ${id}`);
  }
  return found;
}

function title() {
  return screen.getByRole("heading", { name: "Suas cópias" });
}

beforeEach(() => {
  vi.useFakeTimers({
    now: NOW,
    toFake: ["Date", "setInterval", "clearInterval"],
  });
  calls.list.mockReset();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("a copy that expires with the screen open", () => {
  it("stops being offered within a minute, with no new read of the list", async () => {
    await open([ready("a", 30_000)]);
    expect(screen.getByText(new RegExp(READY_TEXT))).toBeTruthy();
    expect(links()).toHaveLength(1);

    passTime(MINUTE);

    expect(screen.getByText(EXPIRED_TEXT)).toBeTruthy();
    expect(screen.queryByText(new RegExp(READY_TEXT))).toBeNull();
    expect(links()).toHaveLength(0);
    expect(calls.list).toHaveBeenCalledTimes(1);
  });

  it("stays ready until its time passes", async () => {
    await open([ready("a", 2 * MINUTE)]);

    passTime(MINUTE);

    expect(links()).toHaveLength(1);
    expect(screen.queryByText(EXPIRED_TEXT)).toBeNull();
  });

  it("is judged again at once when the tab becomes visible after the time", async () => {
    await open([ready("a", 10 * MINUTE)]);
    expect(links()).toHaveLength(1);

    vi.setSystemTime(NOW.getTime() + 11 * MINUTE);
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });

    expect(screen.getByText(EXPIRED_TEXT)).toBeTruthy();
    expect(links()).toHaveLength(0);
    expect(calls.list).toHaveBeenCalledTimes(1);
  });

  it("takes the links of the expired copy only, and leaves the focus on the link of the other", async () => {
    await open([ready("late", 5 * MINUTE), ready("soon", 30_000)]);
    const other = linkOf("late");
    act(() => other.focus());
    expect(document.activeElement).toBe(other);

    passTime(MINUTE);

    expect(links()).toHaveLength(1);
    expect(links()[0]).toBe(other);
    expect(screen.getAllByText(EXPIRED_TEXT)).toHaveLength(1);
    expect(document.activeElement).toBe(other);
  });

  it("sends the focus to the title when it was on the link that left", async () => {
    await open([ready("late", 5 * MINUTE), ready("soon", 30_000)]);
    const leaving = linkOf("soon");
    act(() => leaving.focus());
    expect(document.activeElement).toBe(leaving);

    passTime(MINUTE);

    expect(leaving.isConnected).toBe(false);
    expect(document.activeElement).toBe(title());
  });

  it("sends the focus to the title when the only copy expires under it", async () => {
    await open([ready("a", 30_000)]);
    act(() => linkOf("a").focus());

    passTime(MINUTE);

    expect(document.activeElement).toBe(title());
  });

  it("leaves the focus where it is when it was on another control", async () => {
    await open([ready("a", 30_000)]);
    const refresh = screen.getByRole("button", { name: "Atualizar lista" });
    act(() => refresh.focus());

    passTime(MINUTE);

    expect(links()).toHaveLength(0);
    expect(document.activeElement).toBe(refresh);
  });
});

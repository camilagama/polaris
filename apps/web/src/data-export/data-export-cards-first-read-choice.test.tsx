// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type DataExportCalls, DataExportCards } from "./data-export-cards";
import type { DataExportItem } from "./data-export-model";

const NOW = new Date("2026-11-20T15:00:00.000Z");
const CSV_LABEL = "Planilha (abre no Excel)";

const ready: DataExportItem = {
  errorCode: null,
  expiresAt: new Date(NOW.getTime() + 86_400_000).toISOString(),
  files: [
    { name: "polaris-dados-2026-11-20.zip", ordinal: 0, sizeBytes: 1024 },
  ],
  formats: ["json"],
  id: "pronta",
  requestedAt: new Date(NOW.getTime() - 60_000).toISOString(),
  status: "ready",
};

const fileHref = (id: string, ordinal: number) => `/files/${id}/${ordinal}`;
const calls = {
  list: vi.fn<DataExportCalls["list"]>(),
  listRefusal: vi.fn(() => "A lista não carregou."),
  request: vi.fn<DataExportCalls["request"]>(),
  requestRefusal: vi.fn<DataExportCalls["requestRefusal"]>(),
} satisfies DataExportCalls;

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

/** The first read waits until the test answers it. */
function mountReading() {
  let answer: (items: DataExportItem[]) => void = () => undefined;
  calls.list.mockReturnValueOnce(
    new Promise((resolve) => {
      answer = resolve;
    })
  );
  render(
    <DataExportCards
      calls={calls}
      fileHref={fileHref}
      online
      timeZone="America/Sao_Paulo"
    />
  );
  return (items: DataExportItem[]) =>
    act(async () => {
      answer(items);
      await Promise.resolve();
    });
}

const region = (name: string) => screen.getByRole("region", { name });
const format = () => screen.getByRole("checkbox", { name: CSV_LABEL });
const listFirst = () =>
  region("Suas cópias").compareDocumentPosition(region("Pedir cópia")) ===
  Node.DOCUMENT_POSITION_FOLLOWING;

describe("o formato marcado enquanto a primeira leitura corre", () => {
  it("fica como a pessoa deixou, com o foco no controle, quando a leitura traz uma cópia pronta", async () => {
    const answer = mountReading();
    const before = format().getAttribute("aria-checked");
    format().focus();
    fireEvent.click(format());
    const chosen = format().getAttribute("aria-checked");
    expect(chosen).not.toBe(before);
    const focused = format();
    expect(listFirst()).toBe(false);

    // moving a focused control in the document drops its focus in a browser, so the card must not leave its place
    const card = region("Pedir cópia");
    const removed: Node[] = [];
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        removed.push(...record.removedNodes);
      }
    });
    observer.observe(card.parentElement as HTMLElement, { childList: true });

    await answer([ready]);

    removed.push(
      ...observer.takeRecords().flatMap((record) => [...record.removedNodes])
    );
    observer.disconnect();
    expect(listFirst()).toBe(true);
    expect(format().getAttribute("aria-checked")).toBe(chosen);
    expect(format()).toBe(focused);
    expect(document.activeElement).toBe(focused);
    expect(removed).not.toContain(card);
  });
});

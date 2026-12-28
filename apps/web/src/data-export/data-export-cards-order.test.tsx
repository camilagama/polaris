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

const READY: DataExportItem = {
  errorCode: null,
  expiresAt: "2026-11-21T14:00:00.000Z",
  files: [{ name: "dados.json", ordinal: 1, sizeBytes: 1024 }],
  formats: ["json"],
  id: "exp-ready",
  requestedAt: "2026-11-20T14:00:00.000Z",
  status: "ready",
};

const calls = {
  list: vi.fn<DataExportCalls["list"]>(),
  listRefusal: vi.fn(() => "lista"),
  request: vi.fn<DataExportCalls["request"]>(),
  requestRefusal: vi.fn<DataExportCalls["requestRefusal"]>(),
} satisfies DataExportCalls;

const fileHref = (id: string, ordinal: number) => `/files/${id}/${ordinal}`;

/** The screen with its first read still on the way; `answer` ends it with a copy ready, which changes the order. */
function mountReading() {
  let resolve: (items: readonly DataExportItem[]) => void = () => undefined;
  calls.list.mockReturnValue(
    new Promise((done) => {
      resolve = done;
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
  return {
    answer: () =>
      act(async () => {
        resolve([READY]);
        await Promise.resolve();
      }),
  };
}

const headings = () =>
  screen.getAllByRole("heading").map((heading) => heading.textContent);

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  calls.list.mockReset();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Suas cópias passa para cima sem redesenhar os blocos", () => {
  it("o foco em Atualizar lista fica no mesmo botão", async () => {
    const reading = mountReading();
    const refresh = screen.getByRole("button", { name: "Atualizar lista" });
    refresh.focus();
    expect(headings()).toEqual(["Pedir cópia", "Suas cópias"]);

    await reading.answer();

    expect(headings()).toEqual(["Suas cópias", "Pedir cópia"]);
    expect(document.activeElement).toBe(refresh);
  });

  it("o cartão do pedido guarda o formato desmarcado e o foco", async () => {
    const reading = mountReading();
    const csv = screen.getByRole("checkbox", { name: CSV_LABEL });
    fireEvent.click(csv);
    csv.focus();

    await reading.answer();

    expect(headings()).toEqual(["Suas cópias", "Pedir cópia"]);
    expect(screen.getByRole("checkbox", { name: CSV_LABEL })).toBe(csv);
    expect(csv.getAttribute("aria-checked")).toBe("false");
    expect(document.activeElement).toBe(csv);
  });
});

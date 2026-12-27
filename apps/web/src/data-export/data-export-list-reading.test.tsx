// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type DataExportCalls, DataExportCards } from "./data-export-cards";
import { DataExportList, type DataExportListProps } from "./data-export-list";
import { type DataExportItem, NO_EXPORTS_TEXT } from "./data-export-model";

const NOW = Date.parse("2026-12-15T15:00:00.000Z");
const HOUR = 3_600_000;
const DOWNLOAD_LINK = /^Baixar/;

function ready(id: string, over: Partial<DataExportItem> = {}): DataExportItem {
  return {
    errorCode: null,
    expiresAt: new Date(NOW + HOUR).toISOString(),
    files: [{ name: `${id}.json`, ordinal: 1, sizeBytes: 2048 }],
    formats: ["json"],
    id,
    requestedAt: new Date(NOW - HOUR).toISOString(),
    status: "ready",
    ...over,
  };
}

function listProps(
  over: Partial<DataExportListProps> = {}
): DataExportListProps {
  return {
    exports: [],
    fileHref,
    loadError: null,
    now: NOW,
    online: true,
    onRefresh: () => undefined,
    refreshing: false,
    timeZone: "America/Sao_Paulo",
    ...over,
  };
}

function fileHref(id: string, ordinal: number) {
  return `/files/${id}/${ordinal}`;
}

function hrefs() {
  return screen
    .queryAllByRole("link", { name: DOWNLOAD_LINK })
    .map((link) => link.getAttribute("href"));
}

afterEach(cleanup);

describe("Suas cópias: each file of a copy", () => {
  it("downloads its own file, not the first one of the copy", () => {
    const files = [
      { name: "dados.json", ordinal: 1, sizeBytes: 2048 },
      { name: "planilha.zip", ordinal: 2, sizeBytes: 4096 },
    ];
    render(
      <DataExportList {...listProps({ exports: [ready("a", { files })] })} />
    );
    expect(hrefs()).toEqual(["/files/a/1", "/files/a/2"]);
  });
});

describe("Suas cópias: a failed read", () => {
  it("does not say there is no copy when the first read failed", () => {
    render(
      <DataExportList
        {...listProps({ exports: null, loadError: "Não deu para ler." })}
      />
    );
    expect(screen.getByRole("alert").textContent).toContain(
      "Não deu para ler."
    );
    expect(screen.queryByText(NO_EXPORTS_TEXT)).toBeNull();
  });

  it("keeps the copies already read on screen under the error", () => {
    render(
      <DataExportList
        {...listProps({
          exports: [ready("a")],
          loadError: "Não deu para ler.",
        })}
      />
    );
    expect(screen.getByRole("alert").textContent).toContain(
      "Não deu para ler."
    );
    expect(hrefs()).toEqual(["/files/a/1"]);
  });
});

describe("Suas cópias: the dates", () => {
  it("are in the store's time zone, not in São Paulo's, also where the day differs", () => {
    // half past midnight in São Paulo is still the day before in Manaus
    const copy = ready("a", {
      expiresAt: "2026-12-16T03:30:00.000Z",
      requestedAt: "2026-12-15T03:30:00.000Z",
    });
    render(
      <DataExportList
        {...listProps({ exports: [copy], timeZone: "America/Manaus" })}
      />
    );
    expect(screen.getByText("Pedida em 14/12/2026, 23:30")).toBeTruthy();
    expect(
      screen.getByText(
        "Sua cópia está pronta. Baixe até 15/12/2026,\u00a023:30.",
        {
          normalizer: (text) => text,
        }
      )
    ).toBeTruthy();
  });
});

describe("Suas cópias: the focus on a file", () => {
  it("stays on the same file when a newer copy arrives above it", () => {
    const view = render(
      <DataExportList {...listProps({ exports: [ready("old")] })} />
    );
    const link = screen.getByRole("link", { name: DOWNLOAD_LINK });
    act(() => link.focus());

    view.rerender(
      <DataExportList
        {...listProps({ exports: [ready("new"), ready("old")] })}
      />
    );

    expect(document.activeElement?.getAttribute("href")).toBe("/files/old/1");
  });

  it("is not pulled to the title when the person had left the file before the copy expired", () => {
    const copy = ready("a");
    const view = render(<DataExportList {...listProps({ exports: [copy] })} />);
    const link = screen.getByRole("link", { name: DOWNLOAD_LINK });
    act(() => link.focus());
    act(() => link.blur());
    expect(document.activeElement).toBe(document.body);

    view.rerender(
      <DataExportList
        {...listProps({ exports: [copy], now: NOW + 2 * HOUR })}
      />
    );

    expect(hrefs()).toEqual([]);
    expect(document.activeElement).toBe(document.body);
  });
});

describe("Seus dados: the two cards for a screen reader", () => {
  it("names each region with its own title", async () => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    try {
      const calls: DataExportCalls = {
        list: () => Promise.resolve([]),
        listRefusal: () => "",
        request: vi.fn<DataExportCalls["request"]>(),
        requestRefusal: vi.fn<DataExportCalls["requestRefusal"]>(),
      };
      render(
        <DataExportCards
          calls={calls}
          fileHref={fileHref}
          online
          timeZone="America/Sao_Paulo"
        />
      );
      await act(async () => {
        await Promise.resolve();
      });
      expect(screen.getByRole("region", { name: "Pedir cópia" })).toBeTruthy();
      expect(screen.getByRole("region", { name: "Suas cópias" })).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });
});

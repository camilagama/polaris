// @vitest-environment happy-dom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { DataExportList } from "./data-export-list";
import { type DataExportItem, NO_EXPORTS_TEXT } from "./data-export-model";

const NOW = new Date("2026-11-20T15:00:00.000Z");
const WAIT_TEXT = "Carregando suas cópias…";

const ignore = () => undefined;
const fileHref = (id: string, ordinal: number) => `/files/${id}/${ordinal}`;

const ITEM: DataExportItem = {
  errorCode: null,
  expiresAt: null,
  files: [],
  formats: ["json"],
  id: "export-1",
  requestedAt: new Date(NOW.getTime() - 60_000).toISOString(),
  status: "requested",
};

function renderList(
  exports: readonly DataExportItem[] | null,
  loadError: string | null = null
) {
  return render(
    <DataExportList
      exports={exports}
      fileHref={fileHref}
      loadError={loadError}
      now={NOW.getTime()}
      online
      onRefresh={ignore}
      refreshing={false}
      timeZone="America/Sao_Paulo"
    />
  );
}

afterEach(cleanup);

describe("Suas cópias announces the wait to a screen reader", () => {
  it("has one status with the wait phrase while the list is read, and the skeleton stays hidden from it", () => {
    const view = renderList(null);
    const statuses = view.getAllByRole("status");
    expect(statuses).toHaveLength(1);
    expect(statuses[0]?.textContent).toBe(WAIT_TEXT);
    expect(statuses[0]?.querySelector(".sr-only")?.textContent).toBe(WAIT_TEXT);
    const hidden = statuses[0]?.querySelector(
      '[data-slot="line-skeleton"][aria-hidden="true"]'
    );
    expect(hidden).not.toBeNull();
  });

  it("drops the wait status when the list arrives empty, leaving only the empty refresh status", () => {
    const view = renderList([]);
    expect(view.getByRole("status").textContent).toBe("");
    expect(view.getByText(NO_EXPORTS_TEXT)).toBeTruthy();
  });

  it("drops the wait status when the list arrives with items, leaving only the empty refresh status", () => {
    const view = renderList([ITEM]);
    expect(view.getByRole("status").textContent).toBe("");
    expect(view.queryByText(WAIT_TEXT)).toBeNull();
  });

  it("drops the status when the read failed", () => {
    const view = renderList(null, "Não foi possível carregar.");
    expect(view.queryByRole("status")).toBeNull();
    expect(view.queryByText(WAIT_TEXT)).toBeNull();
  });
});

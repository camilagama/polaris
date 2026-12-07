// @vitest-environment happy-dom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LIST_REFRESHING_TEXT } from "@/lib/list-refresh-text";
import { DataExportList, type DataExportListProps } from "./data-export-list";
import type { DataExportItem } from "./data-export-model";

const NOW = new Date("2026-11-20T15:00:00.000Z");
const WAIT_TEXT = "Carregando suas cópias…";
const REFRESH = "Atualizar lista";

const ITEM: DataExportItem = {
  errorCode: null,
  expiresAt: null,
  files: [],
  formats: ["json"],
  id: "export-1",
  requestedAt: new Date(NOW.getTime() - 60_000).toISOString(),
  status: "requested",
};

function listProps(
  over: Partial<DataExportListProps> = {}
): DataExportListProps {
  return {
    exports: [ITEM],
    fileHref: (id, ordinal) => `/files/${id}/${ordinal}`,
    loadError: null,
    now: NOW.getTime(),
    online: true,
    onRefresh: () => undefined,
    refreshing: false,
    timeZone: "America/Sao_Paulo",
    ...over,
  };
}

function refreshButton(view: ReturnType<typeof render>) {
  return view.getByRole("button", { name: REFRESH }) as HTMLButtonElement;
}

afterEach(cleanup);

describe("Atualizar lista keeps the focus while the list is read again", () => {
  it("stays focused, aria-disabled and never disabled, from the click to the answer", () => {
    const onRefresh = vi.fn();
    const view = render(<DataExportList {...listProps({ onRefresh })} />);
    const button = refreshButton(view);
    act(() => button.focus());
    expect(document.activeElement).toBe(button);

    view.rerender(
      <DataExportList {...listProps({ onRefresh, refreshing: true })} />
    );
    expect(document.activeElement).toBe(button);
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(button.getAttribute("aria-busy")).toBe("true");
    expect(button.disabled).toBe(false);
    expect(button.hasAttribute("disabled")).toBe(false);

    act(() => button.click());
    expect(onRefresh).not.toHaveBeenCalled();

    view.rerender(
      <DataExportList {...listProps({ onRefresh, refreshing: false })} />
    );
    expect(document.activeElement).toBe(button);
    expect(button.getAttribute("aria-disabled")).toBeNull();
    expect(button.getAttribute("aria-busy")).toBe("false");
    act(() => button.click());
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it("keeps the reason of the missing connection while it is read", () => {
    const view = render(
      <DataExportList {...listProps({ online: false, refreshing: true })} />
    );
    const button = refreshButton(view);
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(button.getAttribute("aria-describedby")).toBe(
      "connection-required-text"
    );
    expect(button.hasAttribute("disabled")).toBe(false);
  });
});

describe("Atualizar lista says once that it is updating", () => {
  it("has one status with the refresh phrase while a list on screen is read again, and an empty one after", () => {
    const view = render(
      <DataExportList {...listProps({ refreshing: true })} />
    );
    const statuses = view.getAllByRole("status");
    expect(statuses).toHaveLength(1);
    expect(statuses[0]?.textContent).toBe(LIST_REFRESHING_TEXT);
    expect(statuses[0]?.className).toContain("sr-only");
    expect(view.queryByText(WAIT_TEXT)).toBeNull();

    view.rerender(<DataExportList {...listProps({ refreshing: false })} />);
    expect(view.getAllByRole("status")).toHaveLength(1);
    expect(view.getByRole("status").textContent).toBe("");
    expect(view.queryByText(LIST_REFRESHING_TEXT)).toBeNull();
  });

  it("keeps the status mounted and empty once the list is read, and fills the same node while it is read again", () => {
    const view = render(<DataExportList {...listProps()} />);
    const status = view.getByRole("status");
    expect(status.textContent).toBe("");
    expect(status.className).toContain("sr-only");

    view.rerender(<DataExportList {...listProps({ refreshing: true })} />);
    expect(view.getByRole("status")).toBe(status);
    expect(status.isConnected).toBe(true);
    expect(status.textContent).toBe(LIST_REFRESHING_TEXT);

    view.rerender(<DataExportList {...listProps({ refreshing: false })} />);
    expect(view.getByRole("status")).toBe(status);
    expect(status.isConnected).toBe(true);
    expect(status.textContent).toBe("");
  });

  it("keeps the same empty status over an empty list", () => {
    const view = render(<DataExportList {...listProps({ exports: [] })} />);
    const status = view.getByRole("status");
    expect(status.textContent).toBe("");

    view.rerender(
      <DataExportList {...listProps({ exports: [], refreshing: true })} />
    );
    expect(view.getByRole("status")).toBe(status);
    expect(status.textContent).toBe(LIST_REFRESHING_TEXT);
  });

  it("has only the wait status before the first read", () => {
    const view = render(
      <DataExportList {...listProps({ exports: null, refreshing: false })} />
    );
    expect(view.getAllByRole("status")).toHaveLength(1);
    expect(view.getByRole("status").textContent).toBe(WAIT_TEXT);
  });

  it("says it also over an empty list", () => {
    const view = render(
      <DataExportList {...listProps({ exports: [], refreshing: true })} />
    );
    expect(view.getByRole("status").textContent).toBe(LIST_REFRESHING_TEXT);
  });

  it("says only the wait phrase on the first read, never both", () => {
    const view = render(
      <DataExportList {...listProps({ exports: null, refreshing: true })} />
    );
    const statuses = view.getAllByRole("status");
    expect(statuses).toHaveLength(1);
    expect(statuses[0]?.textContent).toBe(WAIT_TEXT);
    expect(view.queryByText(LIST_REFRESHING_TEXT)).toBeNull();
  });
});

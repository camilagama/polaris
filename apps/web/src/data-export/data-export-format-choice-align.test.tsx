// @vitest-environment happy-dom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type DataExportCalls, DataExportCards } from "./data-export-cards";

const calls = {
  list: vi.fn<DataExportCalls["list"]>(() => new Promise(() => undefined)),
  listRefusal: vi.fn(() => ""),
  request: vi.fn<DataExportCalls["request"]>(),
  requestRefusal: vi.fn<DataExportCalls["requestRefusal"]>(),
} satisfies DataExportCalls;

const fileHref = () => "";

afterEach(cleanup);

describe("FormatChoice alignment", () => {
  it("keeps each box on the first line of a label that wraps", () => {
    render(
      <DataExportCards
        calls={calls}
        fileHref={fileHref}
        online
        timeZone="America/Sao_Paulo"
      />
    );
    const labels = document.querySelectorAll<HTMLLabelElement>(
      'label[for^="data-export-format-"]'
    );
    expect(labels).toHaveLength(3);
    for (const label of labels) {
      const field = label.closest<HTMLElement>('[data-slot="field"]');
      const box = field?.querySelector<HTMLElement>('[data-slot="checkbox"]');
      expect(field?.classList.contains("items-start")).toBe(true);
      expect(box?.classList.contains("mt-[0.1015625rem]")).toBe(true);
      expect(box?.classList.contains("touch:mt-[0.0390625rem]")).toBe(true);
      expect(box?.parentElement).toBe(field);
    }
  });
});

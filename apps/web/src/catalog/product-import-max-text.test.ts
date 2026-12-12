// @vitest-environment happy-dom
import { cleanup, render } from "@testing-library/react";
import { createElement, createRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ImportFileStep } from "./product-import/import-file-step";
import { IMPORT_MAX_BYTES } from "./product-import-csv";
import { IMPORT_FILE_PROBLEM_MESSAGES } from "./product-import-rows";

const LIMIT = `${IMPORT_MAX_BYTES / (1024 * 1024)} MB`;

afterEach(cleanup);

describe("the size limit of the import, in the texts", () => {
  it("the message of a file too large names the limit of the bytes", () => {
    expect(IMPORT_FILE_PROBLEM_MESSAGES.too_large).toContain(LIMIT);
  });

  it("the help line of the file step names the limit of the bytes", () => {
    const { container } = render(
      createElement(ImportFileStep, {
        bodyRef: createRef<HTMLDivElement>(),
        fileName: null,
        offline: null,
        onCancel: vi.fn(),
        onChoose: vi.fn(),
        online: true,
        onRead: vi.fn(),
        problem: null,
        reading: false,
      })
    );
    const hint = container.querySelector("#product-import-file-hint");
    expect(hint?.textContent).toContain(LIMIT);
  });
});

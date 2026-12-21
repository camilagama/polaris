import { describe, expect, it } from "vitest";
import {
  DataExportUnavailableError,
  InvalidExportRequestError,
  normalizeExportFormats,
} from "./data-export";

describe("the refusals of a data export", () => {
  it("refuses a bad list of formats as an invalid request, by code and by message", () => {
    const error = (() => {
      try {
        normalizeExportFormats([]);
      } catch (caught) {
        return caught;
      }
      return null;
    })();
    expect(error).toBeInstanceOf(InvalidExportRequestError);
    expect(error).toMatchObject({
      code: "invalid_export_request",
      message: "invalid_export_request",
    });
  });

  it("carries the code it is built with", () => {
    const error = new InvalidExportRequestError("export_limit_reached");
    expect(error.code).toBe("export_limit_reached");
    expect(error.message).toBe("export_limit_reached");
    expect(error.name).toBe("InvalidExportRequestError");
  });

  it("says an export is not available by code and by message", () => {
    const error = new DataExportUnavailableError();
    expect(error.code).toBe("export_not_available");
    expect(error.message).toBe("export_not_available");
    expect(error.name).toBe("DataExportUnavailableError");
  });
});

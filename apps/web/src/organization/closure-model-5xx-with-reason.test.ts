import { describe, expect, it } from "vitest";
import { CLOSE_UNCONFIRMED_TEXT, closeRefusal } from "./closure-model";

describe("encerramento recusado com 5xx", () => {
  it.each([
    "closure_confirmation_mismatch",
    "organization_not_active",
    "organization_closed",
    "fresh_session_required",
  ])(
    "um 5xx com o motivo %s continua sem confirmação e aponta o painel",
    (reason) => {
      expect(
        closeRefusal({
          code: "INTERNAL_SERVER_ERROR",
          data: { reason },
          status: 500,
        })
      ).toEqual({ panelLink: true, text: CLOSE_UNCONFIRMED_TEXT });
    }
  );

  it("um 5xx com código definitivo também continua sem confirmação", () => {
    expect(closeRefusal({ code: "FORBIDDEN", status: 502 })).toEqual({
      panelLink: true,
      text: CLOSE_UNCONFIRMED_TEXT,
    });
  });
});

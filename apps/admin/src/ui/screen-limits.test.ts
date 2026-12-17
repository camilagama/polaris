import { ACCESS_LOG_MAX_WINDOW_MS } from "@polaris/domain/admin/access-log";
import {
  MAX_PRIVACY_NOTE_LENGTH,
  MAX_PRIVACY_REFERENCE_LENGTH,
} from "@polaris/domain/admin/privacy-case";
import {
  MAX_CASE_REASON_LENGTH,
  MAX_CASE_RESOLUTION_LENGTH,
} from "@polaris/domain/admin/support-access";
import { describe, expect, it } from "vitest";
import { MAX_DAYS } from "../../ui/views/access-log";
import { MAX_RESOLUTION_LENGTH } from "../../ui/views/case";
import {
  MAX_NOTE_LENGTH,
  MAX_REFERENCE_LENGTH,
} from "../../ui/views/privacy-form";
import { MAX_REASON_LENGTH } from "../../ui/views/support-case";

const DAY_MS = 24 * 60 * 60 * 1000;

describe("the limits written on the screens are the server's own", () => {
  it("case screen: the resolution length", () => {
    expect(MAX_RESOLUTION_LENGTH).toBe(MAX_CASE_RESOLUTION_LENGTH);
  });

  it("new support case screen: the reason length", () => {
    expect(MAX_REASON_LENGTH).toBe(MAX_CASE_REASON_LENGTH);
  });

  it("privacy form: the note length", () => {
    expect(MAX_NOTE_LENGTH).toBe(MAX_PRIVACY_NOTE_LENGTH);
  });

  it("privacy form: the reference length", () => {
    expect(MAX_REFERENCE_LENGTH).toBe(MAX_PRIVACY_REFERENCE_LENGTH);
  });

  it("access log screen: the widest period, in days", () => {
    expect(MAX_DAYS * DAY_MS).toBe(ACCESS_LOG_MAX_WINDOW_MS);
  });
});

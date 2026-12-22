import { describe, expect, it } from "vitest";
import {
  InvalidMediaUploadCommandIdError,
  isMediaObjectKey,
  mediaObjectKey,
  mediaStagingMarkerKey,
  parseUploadCommandId,
} from "./media-upload-command";

const commandId = "de305d54-75b4-431b-adb2-eb6b9e546014";
const attemptId = "de305d54-75b4-431b-adb2-eb6b9e546015";
const upperAttemptId = attemptId.toUpperCase();
const fingerprint = "a".repeat(64);
const productId = "0199c2d0-0000-7000-8000-000000000001";

describe("upload command id and attempt id shape", () => {
  it("refuses a v4-looking id whose variant nibble is not 8, 9, a or b", () => {
    expect(() =>
      parseUploadCommandId("de305d54-75b4-431b-0db2-eb6b9e546014")
    ).toThrow(InvalidMediaUploadCommandIdError);
    expect(() =>
      mediaObjectKey(
        "org",
        productId,
        commandId,
        fingerprint,
        "de305d54-75b4-431b-0db2-eb6b9e546015"
      )
    ).toThrow("invalid_media_attempt_id");
  });

  it("refuses an id whose version nibble is not 4", () => {
    expect(() =>
      parseUploadCommandId("de305d54-75b4-131b-adb2-eb6b9e546014")
    ).toThrow(InvalidMediaUploadCommandIdError);
    expect(() =>
      parseUploadCommandId("de305d54-75b4-731b-adb2-eb6b9e546014")
    ).toThrow(InvalidMediaUploadCommandIdError);
  });

  it("answers the command id in lower case so one command is one key whatever the case it came in", () => {
    expect(parseUploadCommandId(commandId.toUpperCase())).toBe(commandId);
  });
});

describe("mediaObjectKey", () => {
  it("refuses a fingerprint with anything before its 64 hex digits", () => {
    expect(() =>
      mediaObjectKey("org", productId, commandId, `z${fingerprint}`, attemptId)
    ).toThrow("invalid_media_upload_fingerprint");
    expect(() =>
      mediaObjectKey("org", productId, commandId, `${fingerprint}z`, attemptId)
    ).toThrow("invalid_media_upload_fingerprint");
  });

  it("accepts an organization id of 255 characters and refuses one of 256", () => {
    expect(
      mediaObjectKey(
        "o".repeat(255),
        productId,
        commandId,
        fingerprint,
        attemptId
      )
    ).toContain(`media/v2/${"o".repeat(255)}/`);
    expect(() =>
      mediaObjectKey(
        "o".repeat(256),
        productId,
        commandId,
        fingerprint,
        attemptId
      )
    ).toThrow("invalid_media_organization_id");
  });

  it("writes the attempt id in lower case", () => {
    const key = mediaObjectKey(
      "org",
      productId,
      commandId,
      fingerprint,
      upperAttemptId
    );

    expect(key.endsWith(`/${attemptId}.webp`)).toBe(true);
  });
});

describe("mediaStagingMarkerKey", () => {
  it("writes the attempt id in lower case", () => {
    const key = mediaStagingMarkerKey(
      upperAttemptId,
      new Date("2026-10-09T11:30:00.000Z")
    );

    expect(key).toBe(`media/staging/v1/2026/10/09/11/${attemptId}.json`);
  });
});

describe("isMediaObjectKey", () => {
  it("accepts the .webp extension in any case, as the key of an attempt id is matched in any case", () => {
    const base = `media/v2/org/${productId}/${commandId}/${fingerprint}/${attemptId}`;

    expect(isMediaObjectKey(`${base}.webp`)).toBe(true);
    expect(isMediaObjectKey(`${base}.WEBP`)).toBe(true);
    expect(isMediaObjectKey(`${base}.png`)).toBe(false);
  });
});

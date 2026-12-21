import { describe, expect, it } from "vitest";
import {
  EXPORT_IMAGE_PART_BYTES,
  EXPORT_LEASE_SECONDS,
  EXPORT_VALIDITY_HOURS,
  FAILED_EXPORT_KEEP_HOURS,
  MAX_EXPORT_ATTEMPTS,
  MAX_EXPORT_DATA_BYTES,
  MAX_EXPORT_IMAGES,
} from "./data-export";

const MIB = 1024 * 1024;

describe("the limits of a data export", () => {
  it("holds an export longer than the 15 minutes a queue consumer can live", () => {
    expect(EXPORT_LEASE_SECONDS).toBeGreaterThan(15 * 60);
    expect(EXPORT_LEASE_SECONDS).toBe(960);
  });

  it("tries a dying run three times and then fails the export", () => {
    expect(MAX_EXPORT_ATTEMPTS).toBe(3);
  });

  it("keeps a failed export for the same hours a ready one can be downloaded", () => {
    expect(FAILED_EXPORT_KEEP_HOURS).toBe(EXPORT_VALIDITY_HOURS);
    expect(FAILED_EXPORT_KEEP_HOURS).toBe(24);
  });

  it("fails an export past 16 MiB of data, 400 images, and splits images in parts of 32 MiB", () => {
    expect(MAX_EXPORT_DATA_BYTES).toBe(16 * MIB);
    expect(MAX_EXPORT_IMAGES).toBe(400);
    expect(EXPORT_IMAGE_PART_BYTES).toBe(32 * MIB);
  });
});

import { describe, expect, it } from "vitest";
import { buildId, publishedAtOf } from "./service-worker-plugin";

const COMMIT = () => "1792504800\n";
const COMMIT_TIME = 1_792_504_800_000;

describe("publishedAtOf: a time from the pipeline that is not a time", () => {
  it("falls back to the commit when the time is 0, in any spelling", () => {
    for (const given of ["0", "00", " 0 "]) {
      expect(publishedAtOf({ POLARIS_BUILD_TIME: given }, COMMIT)).toBe(
        COMMIT_TIME
      );
    }
  });

  it("falls back to the commit when the date is before 1970", () => {
    expect(
      publishedAtOf({ POLARIS_BUILD_TIME: "1969-12-31T23:59:59.000Z" }, COMMIT)
    ).toBe(COMMIT_TIME);
  });

  it("falls back to the commit when the number is too large to be a time", () => {
    expect(publishedAtOf({ POLARIS_BUILD_TIME: "9".repeat(400) }, COMMIT)).toBe(
      COMMIT_TIME
    );
  });

  it("reads a time that has spaces or a line break around it", () => {
    expect(
      publishedAtOf({ POLARIS_BUILD_TIME: " 1792504900000\n" }, COMMIT)
    ).toBe(1_792_504_900_000);
  });
});

describe("publishedAtOf: a commit time that is not a time", () => {
  it("is no time when the commit says 0, a negative, a word or nothing", () => {
    for (const seconds of ["0\n", "-5\n", "abc\n", "", "\n"]) {
      expect(publishedAtOf({}, () => seconds)).toBeNull();
    }
  });

  it("is no time when the pipeline time does not read and the commit says 0", () => {
    expect(
      publishedAtOf({ POLARIS_BUILD_TIME: "ontem" }, () => "0")
    ).toBeNull();
  });

  it("is the commit time in ms for a commit one second after 1970", () => {
    expect(publishedAtOf({}, () => "1")).toBe(1000);
  });
});

describe("buildId: a hashed asset is named after its content", () => {
  it("never reads an asset: only its name goes into the id", () => {
    const read = (file: string) => {
      if (file.startsWith("assets/")) {
        throw new Error(`read the hashed asset ${file}`);
      }
      return Buffer.from(`content of ${file}`);
    };

    expect(() =>
      buildId(["index.html", "assets/app-1a2b3c.js"], read)
    ).not.toThrow();
  });

  it("keeps the id when only the content behind an asset name differs", () => {
    const files = ["index.html", "assets/app-1a2b3c.js"];
    const readWith = (asset: string) => (file: string) =>
      Buffer.from(file.startsWith("assets/") ? asset : "shell");

    expect(buildId(files, readWith("one"))).toBe(
      buildId(files, readWith("two"))
    );
  });
});

import { describe, expect, it } from "vitest";
import { parseEntryArtManifest } from "./entry-art";

const ATTEMPT = "c4d5e6f7-0819-4a2b-9c3d-4e5f60718293";

const idOf = (n: number) => `0b3f7a52-6c1d-4e8a-9f20-1d2c3b4a5e6${n}`;

function image(n: number) {
  const id = idOf(n);
  return {
    focus: "center",
    id,
    large: {
      height: 2000,
      key: `entry-art/v1/${id}/${ATTEMPT}-large.jpg`,
      width: 1600,
    },
    small: {
      height: 1000,
      key: `entry-art/v1/${id}/${ATTEMPT}-small.jpg`,
      width: 800,
    },
  };
}

const manifestOf = (count: number) => ({
  images: Array.from({ length: count }, (_, n) => image(n)),
  version: 3,
});

describe("the entry art manifest: the number of pictures", () => {
  it("reads five pictures, each with an id of its own", () => {
    expect(parseEntryArtManifest(manifestOf(5))?.images).toHaveLength(5);
  });

  it("makes the whole manifest unreadable at six pictures, even when every id is different", () => {
    expect(parseEntryArtManifest(manifestOf(6))).toBeNull();
  });
});

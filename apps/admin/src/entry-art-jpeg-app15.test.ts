import { describe, expect, it } from "vitest";
import { rebuildJpeg } from "./entry-art-jpeg";
import { largeJpeg, segment, text } from "./entry-art-test-support";

/** The far end of the application segments, APP0 to APP15, that a picture may carry and the new file leaves behind. */

const APP15 = segment(0xef, text("feito por um aparelho"));

describe("a picture with an APP15 segment", () => {
  it("is accepted and comes out without it", () => {
    const { bytes } = rebuildJpeg(largeJpeg({ metadata: APP15 }), "large");

    expect(bytes).toEqual(largeJpeg());
  });
});

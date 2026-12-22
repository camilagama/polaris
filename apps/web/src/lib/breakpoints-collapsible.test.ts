import { describe, expect, it } from "vitest";
import { COLLAPSIBLE_QUERY } from "@/lib/breakpoints";

describe("COLLAPSIBLE_QUERY", () => {
  it("opens from 1024 px up (min-width), the line where the sidebar may fold to its icons", () => {
    expect(COLLAPSIBLE_QUERY).toBe("(min-width: 64rem)");
  });
});

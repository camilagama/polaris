import { describe, expect, it } from "vitest";
import { PLATFORM_CUT_REASON } from "./connection";
import {
  CHANGE_CUT_BY_SERVER,
  commonFailureMessage,
  isPlatformCut,
  serverCutWriteMessage,
} from "./rpc-error";

/**
 * The platform's page for a Worker it killed comes with the status the platform gave it; `connection.ts` turns it into
 * the oRPC error of that status (a 500 is `INTERNAL_SERVER_ERROR`) marked `platform_cut`. A cut with exactly 500 is a
 * cut like the 503 one: a direct write told so says it may have been saved, instead of a plain failure. A 499 is none.
 */
const cutWith = (code: string, status: number) =>
  Object.assign(new Error(PLATFORM_CUT_REASON), {
    code,
    data: { reason: PLATFORM_CUT_REASON },
    status,
  });

describe("a call the platform killed with a 500", () => {
  const cut = cutWith("INTERNAL_SERVER_ERROR", 500);

  it("is a platform cut, so the write says it may have been saved", () => {
    expect(isPlatformCut(cut)).toBe(true);
    expect(serverCutWriteMessage(cut)).toBe(CHANGE_CUT_BY_SERVER);
    expect(commonFailureMessage(cut)).toBe(CHANGE_CUT_BY_SERVER);
  });

  it("is no cut one status below, whatever the reason says", () => {
    const below = cutWith("BAD_REQUEST", 499);
    expect(isPlatformCut(below)).toBe(false);
    expect(serverCutWriteMessage(below)).toBeUndefined();
    expect(commonFailureMessage(below)).toBeUndefined();
  });
});

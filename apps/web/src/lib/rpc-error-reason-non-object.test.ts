import { describe, expect, it } from "vitest";
import {
  commonFailureMessage,
  isPlatformCut,
  rpcErrorReason,
  serverCutWriteMessage,
} from "./rpc-error";

/**
 * A call can reject with something that is not an object (a string thrown by a library, `null`, `undefined`): the
 * mapper of failures that every screen runs in its `catch` must say "no reason" and go on to the generic text, never
 * throw out of the `catch` (a `TypeError` there leaves the form with no message and no way back).
 */
const NOT_OBJECTS: unknown[] = ["falha de rede", "", 0, null, undefined, true];

describe("the reason of a rejection that is not an object", () => {
  it.each(NOT_OBJECTS)("%j has no reason", (rejection) => {
    expect(rpcErrorReason(rejection)).toBeUndefined();
  });

  it.each(NOT_OBJECTS)(
    "%j is no platform cut and gets no text of the server's cut",
    (rejection) => {
      expect(isPlatformCut(rejection)).toBe(false);
      expect(serverCutWriteMessage(rejection)).toBeUndefined();
      expect(commonFailureMessage(rejection)).toBeUndefined();
    }
  );
});

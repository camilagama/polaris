import { describe, expect, it } from "vitest";
import { InvalidSyncPayloadError } from "../push";
import { refusedAsPayload } from "./payload-fields";

class ListedError extends Error {}

function thrownBy(run: () => void): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
}

describe("refusedAsPayload", () => {
  it("turns a listed error into a payload refusal that keeps it as the cause", () => {
    const listed = new ListedError();
    const refusal = thrownBy(() =>
      refusedAsPayload(() => {
        throw listed;
      }, [ListedError])
    );
    expect(refusal).toBeInstanceOf(InvalidSyncPayloadError);
    expect((refusal as Error).cause).toBe(listed);
  });

  it("lets any other error go on as it is, so a failure of the server is not a refusal of the command", () => {
    const failure = new TypeError("boom");
    expect(
      thrownBy(() =>
        refusedAsPayload(() => {
          throw failure;
        }, [ListedError])
      )
    ).toBe(failure);
  });
});

// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type Feedback,
  isCompletedRefusal,
  useCommandRunner,
} from "./use-command-runner";

const isOnline = vi.fn();

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  browserConnection: { isOnline: () => isOnline() },
}));

const conflict = { code: "CONFLICT" };
const outsideNotice: Feedback = { kind: "error", text: "Aviso de fora." };

function shown(feedback: Feedback | null): Feedback {
  if (feedback === null) {
    throw new Error("expected a notice");
  }
  return feedback;
}

afterEach(cleanup);

beforeEach(() => {
  isOnline.mockReset();
  isOnline.mockReturnValue(true);
});

async function conflictOf(runner: ReturnType<typeof useCommandRunner>) {
  await act(async () => {
    await runner.run("save", "save", () => Promise.reject(conflict));
  });
}

describe("useCommandRunner: a late read and the notice of a newer command", () => {
  it("the read of an older conflict neither completes the sentence of the newer one nor takes its turn", async () => {
    const { result } = renderHook(() => useCommandRunner());
    await conflictOf(result.current);
    const confirmOlder = result.current.rereadConfirmer();
    await conflictOf(result.current);
    const confirmNewer = result.current.rereadConfirmer();

    act(() => {
      confirmOlder();
    });
    expect(isCompletedRefusal(shown(result.current.feedback))).toBe(false);

    act(() => {
      confirmNewer();
    });
    expect(isCompletedRefusal(shown(result.current.feedback))).toBe(true);
  });
});

describe("useCommandRunner: a read that ends after the notice was cleared or already completed", () => {
  it("does not complete an error notice put there after the notice was cleared", async () => {
    const { result } = renderHook(() => useCommandRunner());
    await conflictOf(result.current);
    const confirm = result.current.rereadConfirmer();
    act(() => {
      result.current.clearFeedback();
    });
    act(() => {
      result.current.setFeedback(outsideNotice);
    });

    act(() => {
      confirm();
    });

    expect(result.current.feedback).toBe(outsideNotice);
  });

  it("completes the sentence once: a second call leaves a later error notice alone", async () => {
    const { result } = renderHook(() => useCommandRunner());
    await conflictOf(result.current);
    const confirm = result.current.rereadConfirmer();
    act(() => {
      confirm();
    });
    expect(isCompletedRefusal(shown(result.current.feedback))).toBe(true);
    act(() => {
      result.current.setFeedback(outsideNotice);
    });

    act(() => {
      confirm();
    });

    expect(result.current.feedback).toBe(outsideNotice);
  });
});

describe("useCommandRunner: clearFeedback", () => {
  it("takes the notice away", async () => {
    const { result } = renderHook(() => useCommandRunner());
    await act(async () => {
      await result.current.run("save", "save", () =>
        Promise.resolve("Despesa salva.")
      );
    });
    expect(result.current.feedback).toEqual({
      kind: "success",
      text: "Despesa salva.",
    });

    act(() => {
      result.current.clearFeedback();
    });

    expect(result.current.feedback).toBeNull();
  });
});

import { act } from "react";
import { vi } from "vitest";

async function settleWithFakeClock(
  release: () => void,
  run: (work: () => Promise<void>) => Promise<void>
) {
  vi.useFakeTimers();
  try {
    await run(async () => {
      release();
      await vi.advanceTimersByTimeAsync(0);
    });
  } finally {
    vi.useRealTimers();
  }
}

/**
 * Settles the old read and drains every promise step it triggers, however many the code under test gains.
 * For a hook that runs without React mounted: a mocked `react` has no `act`.
 */
export function settleLateReadOutsideAct(
  release: () => void = () => undefined
) {
  return settleWithFakeClock(release, (work) => work());
}

/**
 * Same, inside `act`, so the renders the late answer causes are flushed before the test looks. The act
 * environment flag is set around the call as `@testing-library/react` does, because a file that is not a
 * test cannot import that library.
 */
export function settleLateRead(release: () => void = () => undefined) {
  return settleWithFakeClock(release, async (work) => {
    const previous = Reflect.get(globalThis, "IS_REACT_ACT_ENVIRONMENT");
    Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
    try {
      await act(work);
    } finally {
      Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", previous);
    }
  });
}

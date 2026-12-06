import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearOrganizationsClosedHere,
  markOrganizationClosed,
  organizationsClosedHere,
  subscribeOrganizationsClosed,
} from "./organization-closed";

/** Clearing what the session knew of closed stores: it tells the screens only when there was something to forget. */
describe("clearing the stores marked as closed", () => {
  const unsubscribers: (() => void)[] = [];

  afterEach(() => {
    for (const unsubscribe of unsubscribers.splice(0)) {
      unsubscribe();
    }
    clearOrganizationsClosedHere();
  });

  it("tells nobody when nothing was marked", () => {
    const listener = vi.fn();
    unsubscribers.push(subscribeOrganizationsClosed(listener));

    clearOrganizationsClosedHere();

    expect(listener).not.toHaveBeenCalled();
  });

  it("forgets a store marked with no sale refusal, and tells the screens once", () => {
    markOrganizationClosed("a");
    const listener = vi.fn();
    unsubscribers.push(subscribeOrganizationsClosed(listener));

    clearOrganizationsClosedHere();

    expect(organizationsClosedHere()).toEqual([]);
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

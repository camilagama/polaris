import { describe, expect, it, vi } from "vitest";
import {
  clearFirstSteps,
  rememberedFirstSteps,
  rememberFirstSteps,
  subscribeFirstSteps,
} from "./first-steps";

function tabStore() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    removeItem: (key: string) => {
      values.delete(key);
    },
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
  };
}

describe("the end of the session", () => {
  it("tells the foot of the menu that the steps went with it", () => {
    const store = tabStore();
    rememberFirstSteps("org-1", { firstProductId: null }, store);
    const read = vi.fn(() => rememberedFirstSteps("org-1", store));
    const stop = subscribeFirstSteps(read);

    clearFirstSteps(store);
    stop();

    expect(read).toHaveLastReturnedWith(null);
  });
});

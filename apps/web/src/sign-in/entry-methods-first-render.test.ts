// @vitest-environment happy-dom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { EntryMethods } from "./entry-methods";
import { useEntryMethods } from "./entry-methods";

const neverAnswers = () => new Promise<null>(() => undefined);

afterEach(cleanup);

describe("useEntryMethods antes da resposta", () => {
  it("desenha a espera já no primeiro quadro, sem piscar o erro", () => {
    const seen: EntryMethods["state"][] = [];

    renderHook(() => {
      const entry = useEntryMethods(neverAnswers);
      seen.push(entry.methods.state);
      return entry;
    });

    expect(new Set(seen)).toEqual(new Set(["loading"]));
  });
});

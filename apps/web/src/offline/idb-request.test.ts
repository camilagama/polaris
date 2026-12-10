import { describe, expect, it } from "vitest";
import { idbRequest } from "./idb-request";

function fakeRequest<T>(state: { result?: T; error?: DOMException | null }) {
  const source = {
    error: state.error ?? null,
    onerror: null as (() => void) | null,
    onsuccess: null as (() => void) | null,
    result: state.result,
  };
  return source as typeof source & IDBRequest<T>;
}

describe("idbRequest", () => {
  it("resolve com o result quando o onsuccess dispara", async () => {
    const source = fakeRequest({ result: 42 });
    const promise = idbRequest(source);
    source.onsuccess?.();
    await expect(promise).resolves.toBe(42);
  });

  it("rejeita com o error da requisição quando o onerror dispara", async () => {
    const error = new DOMException("cheio", "QuotaExceededError");
    const source = fakeRequest<number>({ error });
    const promise = idbRequest(source);
    source.onerror?.();
    await expect(promise).rejects.toBe(error);
  });

  it("rejeita com indexeddb_request_failed quando o onerror vem sem error", async () => {
    const source = fakeRequest<number>({ error: null });
    const promise = idbRequest(source);
    source.onerror?.();
    await expect(promise).rejects.toThrow(
      new Error("indexeddb_request_failed")
    );
  });
});

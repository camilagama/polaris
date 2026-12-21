import { describe, expect, it } from "vitest";
import type { FetchLike } from "../http";
import { ProviderNotConfiguredError } from "../provider-port";
import { createWooviClient } from "./client";
import { SUBSCRIPTION_ID } from "./test-fixtures";

const APP_ID = "fake-app-id-0123";
const subscriptionsUrl = /^https:\/\/api\.woovi\.com\/api\/v1\/subscriptions\//;

const unreachableFetch: FetchLike = () =>
  Promise.reject(new Error("no_request_expected"));

function clientAt(baseUrl: string, fetch: FetchLike = unreachableFetch) {
  return createWooviClient({ appId: APP_ID, baseUrl, fetch, timeoutMs: 5000 });
}

describe("createWooviClient: the base URL", () => {
  it.each([
    "ftp://api.woovi.com",
    "wss://api.woovi.com",
    "https://:secret@api.woovi.com",
  ])("refuses %s", (baseUrl) => {
    expect(() => clientAt(baseUrl)).toThrow(ProviderNotConfiguredError);
  });

  it("takes several trailing slashes as no path", async () => {
    const urls: string[] = [];
    const fetch: FetchLike = (url) => {
      urls.push(url);
      return Promise.resolve({
        status: 200,
        text: () => Promise.resolve('{"subscription":{}}'),
      });
    };

    await clientAt("https://api.woovi.com//", fetch).getSubscription(
      SUBSCRIPTION_ID
    );

    expect(urls[0]).toMatch(subscriptionsUrl);
  });
});

import { describe, expect, it } from "vitest";
import {
  cleanStderr,
  readApiDeployments,
  readApiVersion,
} from "./verify-deployed-sha.mjs";

const ENV = {
  CLOUDFLARE_ACCOUNT_ID: "0123456789abcdef0123456789abcdef",
  CLOUDFLARE_API_TOKEN: "test-token",
};
const VERSION = "11111111-2222-4333-8444-555555555555";

const answering = (body) => {
  const calls = [];
  const fetchImpl = (url) => {
    calls.push(url);
    return Promise.resolve(Response.json(body));
  };
  return { calls, fetchImpl };
};

describe("what the deployed version check must not let through", () => {
  it("never puts an id with a path before the UUID into the URL", async () => {
    const { calls, fetchImpl } = answering({ result: {}, success: true });
    await expect(
      readApiVersion("polaris-web", `../../x/${VERSION}`, ENV, fetchImpl)
    ).rejects.toThrow("not a UUID");
    expect(calls).toEqual([]);
  });

  it("does not take an answer without `success` for a success", async () => {
    const { fetchImpl } = answering({ result: { deployments: [{}] } });
    await expect(
      readApiDeployments("polaris-web", ENV, fetchImpl)
    ).rejects.toThrow("not a success");
  });

  it("redacts the account id from what the log prints", () => {
    expect(
      cleanStderr(`account ${ENV.CLOUDFLARE_ACCOUNT_ID} failed`, ENV)
    ).toBe("    wrangler: account [redacted] failed");
  });

  it.each(["api_key=abc123", "api-key: abc123", "APIKEY = abc123"])(
    "redacts the value of %s",
    (text) => {
      const clean = cleanStderr(text, {});
      expect(clean).toContain("[redacted]");
      expect(clean).not.toContain("abc123");
    }
  );
});

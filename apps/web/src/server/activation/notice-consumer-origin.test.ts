import { describe, expect, it } from "vitest";
import { activationNoticeEmailConfig } from "./notice-consumer";

const SECRETS = {
  ACTIVATION_SUPPRESSION_HMAC_SECRET: "suppression-secret-0123456789-abcdefgh",
  BETTER_AUTH_SECRET: "better-auth-secret-0123456789-abcdefghij",
  BILLING_PAYER_KEY: "billing-payer-key-0123456789-abcdefghijkl",
  OFFLINE_LEASE_SECRET: "offline-lease-secret-0123456789-abcdefghi",
  RESEND_WEBHOOK_SECRET: `whsec_${btoa("webhook-signing-key-0123456789-abc")}`,
  SYNC_PAYLOAD_HASH_SECRET: "sync-payload-secret-0123456789-abcdefghi",
  UNSUBSCRIBE_TOKEN_SECRET: "unsubscribe-secret-0123456789-abcdefghij",
};

type Bindings = Parameters<typeof activationNoticeEmailConfig>[0];

function configFor(appUrl: string) {
  const bindings = {
    ACTIVATION_EMAIL_FROM: "Polaris <dicas@example.invalid>",
    BETTER_AUTH_BASE_URL: appUrl,
    BILLING_SUPPORT_EMAIL: "suporte@araute.app",
    RESEND_API_KEY: "re_test_key_not_real",
    ...SECRETS,
  } as Bindings;
  return activationNoticeEmailConfig(bindings, true);
}

describe("the app address the tips link back to", () => {
  it.each([
    ["http://localhost:8787", "http://localhost:8787"],
    ["http://127.0.0.1:3000", "http://127.0.0.1:3000"],
  ])("keeps %s, the address of a machine running the app", (url, origin) => {
    expect(configFor(url)?.appBaseUrl).toBe(origin);
  });

  it("keeps only the origin of a secure address", () => {
    expect(configFor("https://app.example/entrar?x=1")?.appBaseUrl).toBe(
      "https://app.example"
    );
  });

  it.each([
    "http://app.example",
    "http://localhost.example",
    "ftp://localhost",
    "not a url",
  ])("leaves the tips off for %s", (url) => {
    expect(configFor(url)).toBeNull();
  });
});

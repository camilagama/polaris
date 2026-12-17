// The pattern of zod's `z.email()` (zod/v4/core/regexes, 4.6.7), which Better Auth runs on the e-mail of sign-up and
// sign-in (400 INVALID_EMAIL) and which the customer contract uses. The screens refuse exactly what that check refuses;
// password-model-email-server-rule.test.ts and customers-model-email-server-rule.test.ts compare the two on a list of
// samples; entry-progressive-server-rule.test.tsx checks that the sign-in and sign-up screens follow it. Copied because
// apps/web does not import zod: update it with the zod version.
export const SERVER_EMAIL_PATTERN =
  /^(?:[A-Za-z0-9_'+-]+\.)*[A-Za-z0-9_'+-]*[A-Za-z0-9_+-]@(?:[A-Za-z0-9][A-Za-z0-9-]*\.)+[A-Za-z]{2,}$/;

/**
 * Redaction policy of the backend's log events (ADR 0089, amended by PR116).
 *
 * One policy for every event: `emit` (the only way out of the logger) runs the
 * whole payload through `redact` before evlog sees it. It works in two ways at
 * any depth (objects, arrays, `Map`/`Set`, `Headers`, `error.cause` chains):
 *
 * - by key name: a key that says what it holds (`password`, `Cookie`,
 *   `customerEmail`, `clientIp`) loses its value, whatever the value looks like;
 * - by value pattern: a string that looks like personal data or a secret
 *   (an e-mail, a CPF/CNPJ, a phone number, a card number, an IP, a bearer
 *   token, a JWT, a URL with credentials) loses that part, whatever the key is.
 *
 * What is masked: password, cookie, token, Authorization, secret, key,
 * phone, e-mail, CPF/CNPJ (also a payment provider's `taxID`), card (also
 * `creditCardHolderInfo`; `creditCardToken` is a secret), the Pix key and the
 * Pix payload (`emv`), the payer of a payment provider's payload (the whole
 * `customer`, `payer`, `holder`, `debitParty`, `creditParty` and `address`
 * objects: name, document, contact, address and bank account; and the payment
 * link of an authorization), and IP. The marker says the category
 * (`[REDACTED:email]`), never the value.
 *
 * Limits, on purpose (ADR 0089 lists them): a boolean or `null` under a
 * sensitive key is kept (it says "there is a password", not the password); a
 * number is masked by key name only, because timestamps and counters have the
 * digits of a phone number, and a counter (`tokenCount`) keeps its value; a
 * string longer than `MAX_TEXT` is cut, together with what the cut may have
 * halved before it, and a container keeps `MAX_ITEMS` entries, so the policy
 * costs the same however large the input is.
 * The only IP exception is the one an ADR asks for and `ipAllowedKeys` lists:
 * today there is none (the access record of ADR 0092 lives in PostgreSQL, never
 * in the log).
 */

type RedactionCategory =
  | "card"
  | "cnpj"
  | "cpf"
  | "email"
  | "ip"
  | "person"
  | "phone"
  | "secret";

/**
 * Keys that may carry an IP address because an ADR asks for the field in the
 * log. Empty: ADR 0092 keeps the IP out of the log (`auth_access_log_*` events
 * carry `requestId` and a reason, never the address). Adding a name here needs
 * the ADR that requires it, named in a comment on the entry.
 */
const ipAllowedKeys: ReadonlySet<string> = new Set<string>();

const MAX_DEPTH = 8;
/** Longest string the patterns read; the rest is cut (a message or a body can be huge). */
const MAX_TEXT = 4096;
/**
 * Left out at the end of a cut text, after masking: the pieces of a datum with
 * spaces in it (a phone, a card) that the cut halved. Longer than any of them.
 */
const CUT_GUARD = 256;
/** Entries kept per object, array, `Map` or `Set`. */
const MAX_ITEMS = 100;

function marker(category: RedactionCategory): string {
  return `[REDACTED:${category}]`;
}

const lowerCase = /[a-z]/;
const upperCase = /[A-Z]/;
const hasDigit = /\d/;
const alnum = /[A-Za-z\d]/;
const hexGroup = /^[\da-f]{1,4}$/i;
const nonAlnum = /[^a-z\d]+/;
const camelBoundary = /([a-z\d])([A-Z])/g;
const acronymBoundary = /([A-Z]+)([A-Z][a-z])/g;
const nonDigit = /\D/g;
const invisible = /\p{Cf}/gu;

/** Splits a key into lowercase words: `clientIP`, `client_ip` and `client-ip` give `client`, `ip`. */
function wordsOf(key: string): string[] {
  return key
    .replaceAll(camelBoundary, "$1 $2")
    .replaceAll(acronymBoundary, "$1 $2")
    .toLowerCase()
    .split(nonAlnum)
    .filter(Boolean);
}

/** Secrets: the word anywhere in the key (`accessToken`, `token_expires`, `newPassword`). */
const secretWords: ReadonlySet<string> = new Set([
  "assertion",
  "authorization",
  "bearer",
  "chave",
  "cookie",
  "cookies",
  "credential",
  "credentials",
  "csrf",
  "dsn",
  // the Pix "copia e cola" payload: it carries the payee's name and Pix key
  "emv",
  "hmac",
  "jwt",
  "otp",
  "pass",
  "passphrase",
  "passwd",
  "password",
  "pin",
  "pwd",
  "secret",
  "secrets",
  "segredo",
  "senha",
  "sid",
  "sig",
  "signature",
  "token",
  "tokens",
]);
/** Spellings that run words together (`apikey`, `setcookie`, `connectionstring`). */
const secretSubstrings = [
  "accesskey",
  "apikey",
  "authorization",
  "connectionstring",
  "cookie",
  "databaseurl",
  "encryptionkey",
  "magiclink",
  "password",
  // `paymentLink`, `paymentLinkUrl`, `paymentLinkID`: the payer's page of a Pix authorization
  "paymentlink",
  // `brCode`, `qrCodeImage`: the same Pix payload as `emv`
  "brcode",
  "qrcodeimage",
  // `pixKey`: a Pix key is a CPF, a CNPJ, an e-mail, a phone or a random key
  "pixkey",
  "privatekey",
  "secretkey",
  "sessionid",
  "sessiontoken",
  "setcookie",
  "signingkey",
  "token",
  "verificationcode",
];
/**
 * A whole key that names a person in a payment provider's payload (Woovi:
 * `customer`, `payer`, `holder`, `debitParty`, `creditParty`, `address`): the
 * object goes as a whole, because its `name` is the person's and a key-by-key
 * policy would keep it. `customerId` and `ipAddress` are other keys.
 */
const personWholeKeys: ReadonlySet<string> = new Set([
  "address",
  "addresses",
  "creditparty",
  "customer",
  "customername",
  "customers",
  "debitparty",
  "endereco",
  "holder",
  "holdername",
  "holders",
  "payer",
  "payername",
  "payers",
]);
/** A whole key that is just `key` or `session` is a secret; `objectKey` and `idempotencyKey` are not. */
const secretWholeKeys: ReadonlySet<string> = new Set(["key", "session"]);
/** Last word that makes a number a count or a size, never the secret itself. */
const counterWords: ReadonlySet<string> = new Set([
  "count",
  "counts",
  "failed",
  "length",
  "ms",
  "sent",
  "size",
  "total",
]);

/**
 * Personal data: the word must end the key (`customerEmail`, `emailAddress`,
 * `phone_number`), so `emailProvider`, `ipCount` and `cardinality` stay.
 */
const piiWords: Readonly<Record<string, RedactionCategory>> = {
  card: "card",
  cartao: "card",
  celular: "phone",
  cnpj: "cnpj",
  cpf: "cpf",
  cvc: "card",
  cvv: "card",
  documento: "cpf",
  email: "email",
  emails: "email",
  fone: "phone",
  ip: "ip",
  ipv4: "ip",
  ipv6: "ip",
  mail: "email",
  mobile: "phone",
  msisdn: "phone",
  pan: "card",
  phone: "phone",
  tel: "phone",
  telefone: "phone",
  whatsapp: "phone",
};
/** Words that may follow a personal-data word and still name the datum itself. */
const piiTail: ReadonlySet<string> = new Set([
  "addr",
  "address",
  "num",
  "number",
  "raw",
  "text",
  "value",
]);
/** Spellings that run words together (`cfconnectingip`, `xforwardedfor`, `creditcard`). */
const piiSubstrings: readonly [string, RedactionCategory][] = [
  ["clientip", "ip"],
  ["connectingip", "ip"],
  ["creditcard", "card"],
  // `taxID`, `taxId`, `tax_id`: the CPF or CNPJ in a payment provider's payload
  ["taxid", "cpf"],
  ["forwardedfor", "ip"],
  ["ipaddress", "ip"],
  ["realip", "ip"],
  ["remoteaddr", "ip"],
  ["remoteip", "ip"],
];

function piiCategory(words: readonly string[]): RedactionCategory | undefined {
  for (let index = words.length - 1; index >= 0; index -= 1) {
    const word = words[index] ?? "";
    const category = piiWords[word];
    if (category !== undefined) {
      return category;
    }
    if (!piiTail.has(word)) {
      return undefined;
    }
  }
  return undefined;
}

/** The category a key name says it holds, or `undefined` for an innocent name. */
function categoryOfKey(key: string): RedactionCategory | undefined {
  const words = wordsOf(key);
  const squashed = words.join("");

  if (
    words.some((word) => secretWords.has(word)) ||
    secretWholeKeys.has(squashed) ||
    secretSubstrings.some((part) => squashed.includes(part))
  ) {
    return "secret";
  }
  if (personWholeKeys.has(squashed)) {
    return "person";
  }
  const substring = piiSubstrings.find(([part]) => squashed.includes(part));
  const category =
    substring?.[1] ??
    piiCategory(words) ??
    (squashed.endsWith("email") ? "email" : undefined);
  if (category === "ip" && ipAllowedKeys.has(key)) {
    return undefined;
  }
  return category;
}

/** True when the last word of the key makes a number a counter (`tokenCount`). */
function isCounterKey(key: string): boolean {
  return counterWords.has(wordsOf(key).at(-1) ?? "");
}

const uuidSplit =
  /(\b[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}\b)/i;

/** `(?<![A-Za-z\d])`: a run of digits inside a longer word or hash is not a document. */
const startsAlone = String.raw`(?<![A-Za-z\d])`;
const endsAlone = String.raw`(?![A-Za-z\d])`;

const cnpjPattern = new RegExp(
  `${startsAlone}(?:[A-Z\\d]{2}\\.[A-Z\\d]{3}\\.[A-Z\\d]{3}/[A-Z\\d]{4}-\\d{2}|\\d{14}|(?=[A-Z\\d]*\\d)(?=[A-Z\\d]*[A-Z])[A-Z\\d]{12}\\d{2})${endsAlone}`,
  "g"
);
const cpfPattern = new RegExp(
  `${startsAlone}(?:\\d{3}[.\\s-]\\d{3}[.\\s-]\\d{3}[-\\s]\\d{2}|\\d{11})${endsAlone}`,
  "g"
);
/** A mobile (`DDD 9xxxx-xxxx`) or landline (`DDD [2-5]xxx-xxxx`) number, with or without separators, with or without `+55`. */
const phonePatterns = [
  // international: a `+`, then digits and the usual separators
  /(?<![A-Za-z\d])\+\d[\d\s().-]{6,18}\d(?![A-Za-z\d])/g,
  // `5511988887777`: the country code without the `+` (WhatsApp, provider payloads)
  new RegExp(
    `${startsAlone}55[1-9]\\d(?:9\\d{8}|[2-5]\\d{7})${endsAlone}`,
    "g"
  ),
  // `(11) 99999-8888`, `11 9999-8888`, `99999-8888`, `9999-8888`
  new RegExp(
    `${startsAlone}(?:\\(?[1-9]\\d\\)?[\\s.-]?)?9?\\d{4}[\\s.-]\\d{4}${endsAlone}`,
    "g"
  ),
  // `11999998888` is caught by the CPF pattern (11 digits); a landline has 10
  new RegExp(`${startsAlone}[1-9]\\d[2-5]\\d{7}${endsAlone}`, "g"),
];
const ipv4Candidate = /(?<![\d.])\d{1,3}(?:\.\d{1,3}){3}(?![\d.]*\d)/g;
const ipv6Candidate =
  /(?<![\w:.])(?:[\da-f]{0,4}:){2,7}[\da-f]{0,4}(?![\w:])/gi;
const cardCandidate = /(?<!\d)\d(?:[\s./-]{0,2}\d){12,18}(?!\d)/g;

/** `postgresql://user:password@host`: what sits between `://` and `@` goes. */
const urlCredentialPattern = /(?<=:\/\/)[^\s/@]+(?=@)/g;

/** `Cookie: a=1; b=2` and `Set-Cookie: ...`: the rest of the line is the secret. */
const cookieHeaderPattern = /\b(?:set-)?cookie\s*[:=][^\r\n]*/gi;

/** The names that make `name=value` a secret, in lower case; each starts with a letter. */
const secretPairNames = [
  "pass(?:word|wd)?",
  "pwd",
  "senha",
  "secret",
  "segredo",
  "token",
  "api[_-]?key",
  "access[_-]?key",
  "private[_-]?key",
  "authorization",
  "session[_-]?(?:id|token|data)",
  "sid",
  "csrf",
  "signature",
  "hmac",
  "credentials?",
];

/** `id` gives `[iI][dD]`: any case without the `i` flag, which would also erase the camel boundary. */
function anyCase(source: string): string {
  return source.replaceAll(
    /[a-z]/g,
    (letter) => `[${letter}${letter.toUpperCase()}]`
  );
}

function camelName(source: string): string {
  return source.charAt(0).toUpperCase() + anyCase(source.slice(1));
}

/** What follows the name up to the value: the rest of it and the separator. */
const secretPairSeparator = String.raw`[\w.-]{0,32}["']?\s*[=:]`;
/** What follows the name: the separator, the scheme of a header and the value. */
const secretPairValue = String.raw`${secretPairSeparator}\s*["']?(?:(?:${anyCase("bearer|basic|token|digest")})\s+)?[^\s"',;&}]+`;

const secretValuePatterns: readonly RegExp[] = [
  // `Authorization: Bearer abc`, `Bearer abc`
  /\bBearer\s+[\w~+/.=-]{6,}/gi,
  // a JWT
  /\beyJ[\w-]{6,}\.[\w-]{6,}\.[\w-]*/g,
  // provider keys: Stripe-like, Asaas (`$aact_`), webhook secrets, GitHub, Slack, AWS
  /\$?\b(?:sk|rk|pk|whsec|ghp|gho|ghs|xox[abprs]|aact)_[\w.-]{8,}/gi,
  /\b(?:AKIA|ASIA)[A-Z\d]{16}\b/g,
  // `password=...`, `"token": "..."`, `session_token=...`, `Authorization: Basic x`
  new RegExp(
    `(?<![A-Za-z])(?:${secretPairNames.join("|")})${secretPairValue}`,
    "gi"
  ),
];

/**
 * `accessToken`, `newPassword`: a capital after a lower case letter starts the
 * name, which must not go on in lower case (`userSidebar` is not a `sid`).
 * After a digit the pattern without case already takes it. A `]` before the
 * name ends the marker of what was glued to it.
 */
const camelSecretName = `(?:${secretPairNames.map(camelName).join("|")})[sS]?(?![a-z])`;
const camelSecretPattern = new RegExp(
  `(?<=[a-z\\]])${camelSecretName}${secretPairValue}`,
  "g"
);
/** Inside the domain of an address, plain or encoded, a name is part of the address. */
const notInDomain = String.raw`(?<!(?:@|%40)[^\s@<>()[\]",;:\\/=?#&]{1,253})`;
/**
 * The same name and separator, kept away from the masks by shape: an e-mail or a
 * token reads across `=` and would take the name with the start of the value.
 * Only where a value follows, so the pattern above masks all that was kept; the
 * `=` that pads a token is not one.
 */
const camelAssignment = new RegExp(
  `((?<=[a-z])(?=${camelSecretName})${notInDomain}${camelSecretName}${secretPairSeparator}(?=\\s*["']?[^\\s"',;&}=]))`,
  "g"
);

/** A long run of base64/URL-safe characters that switches case and digits like random data is a token. */
const tokenShapePattern = /[A-Za-z\d_+=-]{32,}/g;
const TOKEN_CHANGE_RATE = 0.45;

function classOf(char: string): number {
  if (lowerCase.test(char)) {
    return 0;
  }
  return upperCase.test(char) ? 1 : 2;
}

function looksLikeToken(candidate: string): boolean {
  if (
    !(
      lowerCase.test(candidate) &&
      upperCase.test(candidate) &&
      hasDigit.test(candidate)
    )
  ) {
    return false;
  }
  // `ScheduledJobRunOutcomeHandler2Failure` changes class rarely; random data often
  let changes = 0;
  let last = -1;
  for (const char of candidate) {
    if (alnum.test(char)) {
      const current = classOf(char);
      if (last !== -1 && current !== last) {
        changes += 1;
      }
      last = current;
    }
  }
  return changes / candidate.length >= TOKEN_CHANGE_RATE;
}

function luhnOk(digits: string): boolean {
  let sum = 0;
  let double = false;
  for (let index = digits.length - 1; index >= 0; index -= 1) {
    let value = Number(digits.charAt(index));
    if (double) {
      value *= 2;
      if (value > 9) {
        value -= 9;
      }
    }
    sum += value;
    double = !double;
  }
  return sum % 10 === 0;
}

function isIpv4(candidate: string): boolean {
  return candidate.split(".").every((octet) => Number(octet) <= 255);
}

function isIpv6(candidate: string): boolean {
  const groups = candidate.split(":");
  if (candidate.includes("::")) {
    return (
      candidate.split("::").length === 2 &&
      groups.length <= 9 &&
      groups.every((group) => group.length <= 4)
    );
  }
  return groups.length === 8 && groups.every((group) => hexGroup.test(group));
}

const emailLocal = /[^\s@<>()[\]",;:\\]/;
const emailDomain = /[^\s@<>()[\]",;:\\/]/;
/** Either side of a `%40`: the delimiters of a URL also end it, so the rest of the address stays readable. */
const encodedEmailPart = /[^\s@<>()[\]",;:\\/?#&=]/;

const numberLocalPart = /^[\d.-]+$/;
const numberChar = /[\d\s().+-]/;
const numberStart = /[\d(+]/;
/** The `/` inside a card or a CNPJ, not the one of a path: a digit or a letter of the root comes before it. */
const slashInNumber = /[\dA-Z]\/$/;
/** The last group of a card or of a CNPJ written with slashes. */
const slashTail = /^(?:[\d.-]+|[A-Z\d]{4}-\d{2})$/;

/**
 * Where the address before a `%40` begins. Digits alone may be the last group of
 * a number written with spaces (`(11) 98888 7777%40c.us`): the number goes
 * whole, or its first groups would be left for no pattern to recognize.
 */
function encodedStart(
  text: string,
  start: number,
  at: number,
  floor: number
): number {
  let first = start;
  if (numberLocalPart.test(text.slice(start, at))) {
    let index = start - 1;
    while (index >= floor && numberChar.test(text.charAt(index))) {
      if (numberStart.test(text.charAt(index))) {
        first = index;
      }
      index -= 1;
    }
  }
  return first;
}

/**
 * E-mail addresses, found from each `sign` outwards and never past another one:
 * linear, where a pattern that starts at every character of a long word would
 * not be.
 */
function maskAddresses(
  text: string,
  sign: "@" | "%40",
  local: RegExp,
  host: RegExp,
  leaveSlashTails = false
): string {
  let at = text.indexOf(sign);
  let out = "";
  let copied = 0;
  while (at !== -1) {
    let start = at;
    while (
      start > copied &&
      local.test(text.charAt(start - 1)) &&
      !text.startsWith(sign, start - sign.length)
    ) {
      start -= 1;
    }
    const afterSign = at + sign.length;
    let end = afterSign;
    while (
      end < text.length &&
      host.test(text.charAt(end)) &&
      !text.startsWith(sign, end)
    ) {
      end += 1;
    }
    // a trailing dot ends a sentence, it is not part of the host
    while (end > afterSign && text.charAt(end - 1) === ".") {
      end -= 1;
    }
    const domain = text.slice(afterSign, end);
    const from = sign === "%40" ? encodedStart(text, start, at, copied) : start;
    const left =
      leaveSlashTails &&
      slashInNumber.test(text.slice(Math.max(0, from - 2), from)) &&
      slashTail.test(text.slice(start, at));
    if (
      start < at &&
      domain.includes(".") &&
      !domain.startsWith(".") &&
      !left
    ) {
      out += text.slice(copied, from) + marker("email");
      copied = end;
      at = text.indexOf(sign, end);
    } else {
      at = text.indexOf(sign, at + 1);
    }
  }
  return out + text.slice(copied);
}

/** Addresses encoded for a URL (`maria%40example.com`). */
function maskEncodedEmails(text: string, leaveSlashTails = false): string {
  return maskAddresses(
    text,
    "%40",
    encodedEmailPart,
    encodedEmailPart,
    leaveSlashTails
  );
}

/** Plain and encoded addresses; a number with slashes before a `%40` is left for the number patterns. */
function maskEmails(text: string): string {
  return maskEncodedEmails(
    maskAddresses(text, "@", emailLocal, emailDomain),
    true
  );
}

/** Secrets first and over the whole text: a token shaped like a UUID is still a token. */
function scrubSecrets(text: string): string {
  let result = text
    .replace(cookieHeaderPattern, marker("secret"))
    .replace(urlCredentialPattern, marker("secret"));
  for (const pattern of secretValuePatterns) {
    result = result.replace(pattern, marker("secret"));
  }
  return result;
}

function scrubPersonal(text: string): string {
  let result = maskEmails(text);
  result = result.replace(cardCandidate, (match) =>
    luhnOk(match.replaceAll(nonDigit, "")) ? marker("card") : match
  );
  result = result.replace(cnpjPattern, marker("cnpj"));
  result = result.replace(cpfPattern, marker("cpf"));
  for (const pattern of phonePatterns) {
    result = result.replace(pattern, marker("phone"));
  }
  // what was left before a `%40` and no number pattern took
  result = maskEncodedEmails(result);
  result = result.replace(ipv4Candidate, (match) =>
    isIpv4(match) ? marker("ip") : match
  );
  result = result.replace(ipv6Candidate, (match) =>
    isIpv6(match) ? marker("ip") : match
  );
  return result.replace(tokenShapePattern, (match) =>
    looksLikeToken(match) ? marker("secret") : match
  );
}

/** Runs `mask` on what lies between the matches of `kept`, which go through as they are. */
function maskAround(
  text: string,
  kept: RegExp,
  mask: (part: string) => string
): string {
  // `split` with a capture group keeps the matches at the odd positions
  return text
    .split(kept)
    .map((part, index) => (index % 2 === 1 ? part : mask(part)))
    .join("");
}

function scrub(text: string): string {
  const personal = maskAround(scrubSecrets(text), camelAssignment, (part) =>
    // the UUIDs are ids
    maskAround(part, uuidSplit, scrubPersonal)
  );
  // last: a value with spaces (a card, a CPF) is by now one marker, and goes whole
  return personal.replace(camelSecretPattern, marker("secret"));
}

/**
 * Where the run of a token or of an address ends. What may go across these (a
 * card with spaces, an apostrophe in an address) is left to `CUT_GUARD`.
 */
const runBreak = /[\s"'<>{},;&]/;

/** The text without its last unbroken run: a token or an address of any length may be halved there. */
function withoutLastRun(text: string): string {
  let end = text.length;
  while (end > 0 && !runBreak.test(text.charAt(end - 1))) {
    end -= 1;
  }
  return text.slice(0, end);
}

/** The compatibility form (full-width digits, `＠`) without the invisible characters. */
function compatible(text: string): string {
  return text.normalize("NFKC").replaceAll(invisible, "");
}

/**
 * The text with every personal-data or secret-looking part masked. The patterns
 * read the compatibility form, and the text is only replaced by that form when
 * something was masked or the text was cut.
 *
 * Nothing past `MAX_TEXT` is read, so a datum the cut halves is not recognized:
 * the run it may be in goes before the patterns, and the last `CUT_GUARD`
 * characters go after them, once the whole data there have been masked.
 */
export function redactText(text: string): string {
  if (text.length > MAX_TEXT) {
    const head = withoutLastRun(compatible(text.slice(0, MAX_TEXT)));
    return `${scrub(head).slice(0, -CUT_GUARD)}[TRUNCATED]`;
  }
  const plain = compatible(text);
  const scrubbed = scrub(plain);
  return scrubbed === plain ? text : scrubbed;
}

function redactError(
  error: Error,
  depth: number,
  seen: WeakSet<object>
): Record<string, unknown> {
  const out = new Map<string, unknown>([
    ["message", redactText(error.message)],
    ["name", redactText(error.name)],
  ]);
  if (error.stack !== undefined) {
    out.set("stack", redactText(error.stack));
  }
  if ("cause" in error) {
    out.set("cause", redactValue(error.cause, depth + 1, seen));
  }
  if (error instanceof AggregateError) {
    out.set("errors", redactValue(error.errors, depth + 1, seen));
  }
  // own enumerable extras (`code`, `status`, a provider payload)
  addEntries(out, Object.entries(error), depth + 1, seen);
  return Object.fromEntries(out);
}

function redactEntry(
  key: string,
  value: unknown,
  depth: number,
  seen: WeakSet<object>
): unknown {
  const category = categoryOfKey(key);
  if (category === undefined) {
    return redactValue(value, depth, seen);
  }
  // "there is a password" says nothing about the password; a count is not one either
  if (
    typeof value === "boolean" ||
    value === null ||
    value === undefined ||
    (typeof value === "number" && isCounterKey(key))
  ) {
    return value;
  }
  return marker(category);
}

/** Adds up to `MAX_ITEMS` entries to `out`, masking the names too, and counts the ones left out. */
function addEntries(
  out: Map<string, unknown>,
  entries: Iterable<[unknown, unknown]>,
  depth: number,
  seen: WeakSet<object>
): void {
  const limit = out.size + MAX_ITEMS;
  let dropped = 0;
  for (const [rawKey, value] of entries) {
    if (out.size >= limit) {
      dropped += 1;
      continue;
    }
    const key = String(rawKey);
    // a key can carry data too (`{ "maria@example.com": 1 }`)
    const masked = redactText(key);
    let safeKey = masked;
    let suffix = 1;
    while (safeKey !== key && out.has(safeKey)) {
      suffix += 1;
      safeKey = `${masked}#${suffix}`;
    }
    out.set(safeKey, redactEntry(key, value, depth, seen));
  }
  if (dropped > 0) {
    out.set("[TRUNCATED]", dropped);
  }
}

function redactRecord(
  entries: Iterable<[unknown, unknown]>,
  depth: number,
  seen: WeakSet<object>
): Record<string, unknown> {
  // `fromEntries` defines own properties: a key named `__proto__` stays data
  const out = new Map<string, unknown>();
  addEntries(out, entries, depth, seen);
  return Object.fromEntries(out);
}

function redactList(
  items: readonly unknown[],
  depth: number,
  seen: WeakSet<object>
): unknown[] {
  const kept = items
    .slice(0, MAX_ITEMS)
    .map((item) => redactValue(item, depth + 1, seen));
  if (items.length > MAX_ITEMS) {
    kept.push(`[TRUNCATED:${items.length - MAX_ITEMS}]`);
  }
  return kept;
}

/** Objects with a known safe reading; `handled: false` for a plain object, an array, a `Map` or a `Set`. */
function redactSpecial(
  value: object,
  depth: number,
  seen: WeakSet<object>
): { handled: boolean; result?: unknown } {
  if (value instanceof Date) {
    return {
      handled: true,
      result: Number.isNaN(value.getTime()) ? null : value.toISOString(),
    };
  }
  if (value instanceof Error) {
    return { handled: true, result: redactError(value, depth, seen) };
  }
  if (
    value instanceof String ||
    value instanceof Number ||
    value instanceof Boolean
  ) {
    return { handled: true, result: redactValue(value.valueOf(), depth, seen) };
  }
  if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) {
    return { handled: true, result: `[BINARY:${value.byteLength}]` };
  }
  if (value instanceof URL) {
    return { handled: true, result: redactText(value.href) };
  }
  if (value instanceof Headers || value instanceof URLSearchParams) {
    return {
      handled: true,
      result: redactRecord(value.entries(), depth + 1, seen),
    };
  }
  if (value instanceof Request || value instanceof Response) {
    return { handled: true, result: `[${value.constructor.name}]` };
  }
  return { handled: false };
}

/** Walks any value; what it cannot represent safely is dropped or replaced by a marker. */
function redactValue(
  value: unknown,
  depth = 0,
  seen: WeakSet<object> = new WeakSet()
): unknown {
  switch (typeof value) {
    case "string":
      return redactText(value);
    case "number":
    case "boolean":
    case "undefined":
      return value;
    case "bigint":
      return value.toString();
    case "object":
      break;
    default:
      // functions and symbols are not log data
      return undefined;
  }
  if (value === null) {
    return null;
  }
  if (depth >= MAX_DEPTH) {
    return "[TRUNCATED]";
  }
  if (seen.has(value)) {
    return "[CIRCULAR]";
  }
  seen.add(value);
  try {
    const special = redactSpecial(value, depth, seen);
    if (special.handled) {
      return special.result;
    }
    if (Array.isArray(value)) {
      return redactList(value, depth, seen);
    }
    if (value instanceof Set) {
      return redactList([...value], depth, seen);
    }
    if (value instanceof Map) {
      return redactRecord(value.entries(), depth + 1, seen);
    }
    return redactRecord(Object.entries(value), depth + 1, seen);
  } finally {
    // a shared (non-circular) reference may appear twice; only a cycle is cut
    seen.delete(value);
  }
}

/** Redacts the fields of one event. Always returns a new object; throws only if the input does (a getter). */
export function redact(
  fields: Readonly<Record<string, unknown>>
): Record<string, unknown> {
  return redactRecord(Object.entries(fields), 0, new WeakSet());
}

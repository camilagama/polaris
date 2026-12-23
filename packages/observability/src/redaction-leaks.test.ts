import { describe, expect, it } from "vitest";
import { redact, redactText } from "./redaction";

/** Every value here is made up. */
describe("a secret named in camelCase inside a free text", () => {
  it.each([
    ['{"accessToken":"inventado123"}', '{"access[REDACTED:secret]"}'],
    ['{"newPassword":"inventado123"}', '{"new[REDACTED:secret]"}'],
  ])("masks %s", (text, expected) => {
    expect(redactText(text)).toBe(expected);
  });

  it.each([
    "oldPass",
    "newPassword",
    "rootPasswd",
    "userPwd",
    "novaSenha",
    "clientSecret",
    "meuSegredo",
    "refreshToken",
    "refreshTokens",
    "refreshTOKEN",
    "myApiKey",
    "myApi_key",
    "myAccessKey",
    "myPrivateKey",
    "proxyAuthorization",
    "userSessionId",
    "userSessionToken",
    "userSessionData",
    "userSid",
    "xCsrf",
    "webhookSignature",
    "bodyHmac",
    "awsCredential",
    "awsCredentials",
    "sha256Token",
    "newPasswordConfirmation",
  ])("masks the value of %s", (name) => {
    for (const text of [`${name}=inventado123`, `"${name}": "inventado123"`]) {
      const out = redactText(text);

      expect(out).toContain("[REDACTED:secret]");
      expect(out).not.toContain("inventado123");
    }
  });

  it.each([
    "123 456 789 09",
    "+55 11 98888 7777",
    "+1 415 555 0100",
    "(11) 98888 7777",
    "4111 1111 1111 1111",
  ])("leaves nothing of %s behind the name", (datum) => {
    expect(redactText(`clientSecret: ${datum} fim`)).toBe(
      "client[REDACTED:secret] fim"
    );
  });

  const tokenRun = "Xk3Jd9Qp2LmN8vRt5YbW7cZa1EfG4hUi";

  // the masks by shape read across `=`: they must not take the name with the start of the value
  it.each([
    [`accessToken=${tokenRun}/inventadoResto`, "access[REDACTED:secret]"],
    ["dbPassword=ab@cd.ef/inventadoResto", "db[REDACTED:secret]"],
    ["dbPassword=ab%40cd.ef/inventadoResto", "db[REDACTED:secret]"],
    [
      `userToken='${tokenRun}/inventadoResto' fim`,
      "user[REDACTED:secret]' fim",
    ],
    ["clientSecret=4111 1111 1111 1111 fim", "client[REDACTED:secret] fim"],
    ["clientSecret=123 456 789 09 fim", "client[REDACTED:secret] fim"],
  ])("leaves nothing of the value in %s", (text, expected) => {
    expect(redactText(text)).toBe(expected);
  });

  it.each([
    ["maria@example.com", "[REDACTED:email]"],
    [tokenRun, "[REDACTED:secret][REDACTED:secret]"],
  ])("leaves nothing when the name is glued to %s", (datum, expected) => {
    expect(redactText(`${datum}Token=inventado123`)).toBe(expected);
  });

  it.each([
    "Xk3Jd9Qp2LmN8vRt5YbW7cZa1EfaSid==",
    "Xk3Jd9Qp2LmN8vRt5YbW7cZa1EfaPwd=",
  ])("takes a token that only ends like a name whole, %s", (token) => {
    expect(redactText(token)).toBe("[REDACTED:secret]");
  });

  it.each(["aToken.11999998888=", "aToken.11999998888= &pagina=2"])(
    "still reads what is between a name and no value, in %s",
    (text) => {
      expect(redactText(text)).not.toContain("11999998888");
    }
  );

  it("takes the scheme of the header with the value", () => {
    expect(redactText("proxyAuthorization: BASIC aW52ZW50YWRv")).toBe(
      "proxy[REDACTED:secret]"
    );
  });

  it.each([
    "compass=norte",
    "bypass: sim",
    "userSidebar: aberto",
    "newPassenger=2",
    "theSecretariat: centro",
    "gridTokenizer: ativo",
    "onSignatureless: nada",
    "o pedido foi salvo sem erro: tudo certo",
  ])("leaves %s as it is", (text) => {
    expect(redactText(text)).toBe(text);
  });
});

describe("an e-mail address encoded for a URL", () => {
  it.each([
    ["maria%40example.com", "[REDACTED:email]"],
    [
      "https://loja.test/busca?email=maria%40example.com&pagina=2",
      "https://loja.test/busca?email=[REDACTED:email]&pagina=2",
    ],
    [
      "GET /clientes/maria.souza%40example.com.br/pedidos",
      "GET /clientes/[REDACTED:email]/pedidos",
    ],
    [
      "de=ana%40example.com&para=bia%40example.com#fim",
      "de=[REDACTED:email]&para=[REDACTED:email]#fim",
    ],
    [
      "escreva a maria%2Bloja%40example.com. Obrigado",
      "escreva a [REDACTED:email]. Obrigado",
    ],
    ["x%40%40maria%40example.com", "x%40%40[REDACTED:email]"],
  ])("masks %s", (text, expected) => {
    expect(redactText(text)).toBe(expected);
  });

  it.each([
    "(11) 98888 7777",
    "+55 11 98888-7777",
    "123 456 789 09",
    "4111 1111 1111 1111",
  ])("takes the whole of %s before a %%40", (number) => {
    expect(redactText(`de ${number}%40c.us fim`)).toBe(
      "de [REDACTED:email] fim"
    );
  });

  it.each([
    ["11.222.333/0001-81", "[REDACTED:cnpj]%40c.us"],
    ["12.ABC.345/01DE-35", "[REDACTED:cnpj]%40c.us"],
    ["4111/1111/1111/1111", "[REDACTED:card]%40c.us"],
    ["4111/1111/1111 1111", "[REDACTED:card]%40c.us"],
    // no number pattern takes it, so it goes as part of the address
    ["lote 7/12345", "lote 7/[REDACTED:email]"],
  ])("leaves no group of %s before an encoded @", (number, masked) => {
    expect(redactText(`de ${number}%40c.us fim`)).toBe(`de ${masked} fim`);
  });

  it.each([
    "maria.11999998888%40example.com",
    "maria.silva%4030031234.com",
    "maria.silva%40123456789.com",
    "55 11 9 8888 7777%40c.us",
  ])("takes the whole address when it has numbers, %s", (text) => {
    expect(redactText(text)).toBe("[REDACTED:email]");
  });

  it.each(["55 11 9 8888 7777", "5511988887777"])(
    "takes %s whole after the / of a path",
    (number) => {
      expect(redactText(`GET /contatos/${number}%40c.us`)).toBe(
        "GET /contatos/[REDACTED:email]"
      );
    }
  );

  it("takes the groups that no number pattern reads", () => {
    expect(redactText("q=%3D123 456 789 09%40c.us")).toBe(
      "q=%3D[REDACTED:email]"
    );
  });

  it.each([
    "maria.souza@lojaSecret.com.br",
    "maria.souza@mail.lojaSenha.com",
    "maria.souza%40lojaToken.com.br",
  ])("takes %s whole, with a name inside its domain", (address) => {
    expect(redactText(`${address}: caixa cheia`)).toBe(
      "[REDACTED:email]: caixa cheia"
    );
  });

  it("masks it inside the address of a link", () => {
    const { link } = redact({
      link: new URL("https://loja.test/?de=maria%40example.com"),
    }) as { link: string };

    expect(link).toBe("https://loja.test/?de=[REDACTED:email]");
  });

  it.each([
    "100%40 de desconto",
    "%40example.com",
    "maria%40localhost",
    "maria%40.example",
  ])("leaves %s as it is", (text) => {
    expect(redactText(text)).toBe(text);
  });
});

const CUT = 4096;
const MARK = "[TRUNCATED]";

/** A text of `length` harmless characters that ends in a space. */
function filler(length: number): string {
  return `${"zz ".repeat(Math.floor(length / 3))}${" ".repeat(length % 3)}`;
}

/**
 * What is kept of a cut text has to be the beginning of the text with the datum masked, or of the text up to the
 * word that announces it: a piece of the datum makes it neither.
 */
function expectNoPiece(
  start: number,
  datum: string,
  masked: string,
  announce = ""
): void {
  const lead = filler(start);
  const after = " zz".repeat(200);
  const out = redactText(`${lead}${datum}${after}`);

  expect(out.endsWith(MARK)).toBe(true);
  const kept = out.slice(0, -MARK.length);
  expect(
    [`${lead}${masked}${after}`, `${lead}${announce}`].some((safe) =>
      safe.startsWith(kept)
    ),
    `start ${start}: …${kept.slice(-60)}`
  ).toBe(true);
}

const email = "[REDACTED:email]";
const secret = "[REDACTED:secret]";
const jwt =
  "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJpbnZlbnRhZG8ifQ.c2lnbmF0dXJhaW52ZW50YWRh";

describe("a datum that the cut goes through", () => {
  it.each([
    ["an e-mail", "maria.souza@example.com", email, ""],
    ["an encoded e-mail", "maria.souza%40example.com", email, ""],
    ["a CPF", "123.456.789-09", "[REDACTED:cpf]", ""],
    ["a CPF with spaces", "123 456 789 09", "[REDACTED:cpf]", ""],
    ["a phone with spaces", "+55 11 98888 7777", "[REDACTED:phone]", ""],
    ["a local phone", "(11) 98888 7777", "[REDACTED:phone]", ""],
    ["a card", "4111 1111 1111 1111", "[REDACTED:card]", ""],
    ["a bearer token", "Bearer inventado123456", secret, "Bearer "],
    ["a JWT", jwt, secret, ""],
    ["a password pair", "senha=inventado123456", secret, "senha="],
    ["a spaced password pair", "senha = inventado123", secret, "senha = "],
  ])("leaves no piece of %s", (_name, datum, masked, announce) => {
    // from before the part of the cut text that is left out to after the cut
    for (let start = CUT - 320 - datum.length; start <= CUT + 2; start += 1) {
      expectNoPiece(start, datum, masked, announce);
    }
  });

  // halved, none of these is recognized by a pattern
  it.each([
    ["a JWT", `eyJhbGciOiJIUzI1NiJ9.${"a".repeat(2000)}.sig`, secret],
    ["an e-mail", `${"maria.".repeat(300)}@example.com`, email],
  ])(
    "leaves no piece of %s longer than what is left out",
    (_n, datum, mask) => {
      for (const before of [30, 300, 700, 1500]) {
        expectNoPiece(CUT - before, datum, mask);
      }
    }
  );

  it("keeps almost all of a long text of words and says it was cut", () => {
    const out = redactText("zz ".repeat(3000));

    expect(out.endsWith(MARK)).toBe(true);
    expect(out.length).toBeGreaterThan(3800);
    expect(out.length).toBeLessThanOrEqual(CUT + MARK.length);
  });
});

describe("the extra fields of an error", () => {
  function extrasOf(extras: Record<string, unknown>) {
    const { error } = redact({
      error: Object.assign(new Error("falhou"), extras),
    }) as { error: Record<string, unknown> };
    return error;
  }

  it("masks a name that is data, and keeps two of them apart", () => {
    const error = extrasOf({
      "ana@example.com": 1,
      "bia@example.com": 2,
    });

    expect(error["[REDACTED:email]"]).toBe(1);
    expect(error["[REDACTED:email]#2"]).toBe(2);
    expect(JSON.stringify(error)).not.toContain("example.com");
  });

  it("says how many did not fit", () => {
    const error = extrasOf(
      Object.fromEntries(
        Array.from({ length: 150 }, (_, index) => [`campo${index}`, index])
      )
    );

    expect(error["[TRUNCATED]"]).toBe(50);
    expect(error.campo99).toBe(99);
    expect(error).not.toHaveProperty("campo100");
  });

  it("says nothing when all of them fit", () => {
    expect(extrasOf({ campo: 1 })).not.toHaveProperty("[TRUNCATED]");
  });
});

describe("a key name that says what it holds", () => {
  it.each([
    ["credential", "secret"],
    ["passwd", "secret"],
    ["sig", "secret"],
    ["awssecretkey", "secret"],
    ["holders", "person"],
    ["payers", "person"],
    ["ipv4", "ip"],
    ["peerIpv6", "ip"],
    ["cpfNum", "cpf"],
    ["phone_num", "phone"],
  ])("masks %s as %s", (key, category) => {
    expect(redact({ [key]: "inventado" })).toEqual({
      [key]: `[REDACTED:${category}]`,
    });
  });
});

describe("how long hostile texts take", () => {
  const repeated = (piece: string, length: number) =>
    piece.repeat(Math.ceil(length / piece.length)).slice(0, length);

  it.each([
    "aToken",
    "aToken ",
    "aPass",
    "aTokens.",
    "aApiKey    ",
    "%40",
    "a%40",
    "a%40b.",
    "a",
    "a ",
    "a&",
    "password.",
    "a.",
    "a-",
    "1-",
    "token",
    "@",
    "a@",
    "1.",
    ":",
    "4",
    "aToken=",
    "aToken= ",
    "]%40",
    "[REDACTED:cpf]",
    "[REDACTED:cpf]%40",
  ])("finishes on %j repeated", (piece) => {
    const huge = repeated(piece, 1024 * 1024);
    // the longest text the patterns read whole: a longer one loses its last run
    const whole = repeated(piece, CUT);
    const started = performance.now();

    redactText(huge);
    for (let turn = 0; turn < 20; turn += 1) {
      redactText(whole);
    }

    expect(performance.now() - started).toBeLessThan(1500);
  });
});

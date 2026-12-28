import { render } from "react-email";
import { describe, expect, it } from "vitest";
import {
  EmailVerificationEmail,
  ExistingAccountEmail,
  LoginUnlockEmail,
  PasswordNoticeEmail,
  PasswordResetEmail,
} from "./emails";

const url = "https://polaris.example.invalid/pagina#token=inventado";

const emails = [
  ["a confirmação", <EmailVerificationEmail key="1" url={url} />],
  ["a redefinição", <PasswordResetEmail key="2" url={url} />],
  ["o desbloqueio", <LoginUnlockEmail key="3" url={url} />],
  ["a senha trocada", <PasswordNoticeEmail key="4" kind="changed" url={url} />],
  ["a senha adicionada", <PasswordNoticeEmail key="5" kind="set" url={url} />],
  ["a conta que já existe", <ExistingAccountEmail key="6" url={url} />],
] as const;

const HTML_TAG = /<html[^>]*>/;
const LINK_TARGET = /<a [^>]*href="([^"]*)"/g;
const REACT_MARKER = /<!-- -->/g;
const HEADING = /<h2[^>]*>([^<]*)<\/h2>/;
const PREVIEW = /data-skip-in-text="true">([^<]*)</;

describe.each(emails)("o e-mail: %s", (_name, email) => {
  it("se declara em português", async () => {
    const html = await render(email);

    expect(HTML_TAG.exec(html)?.[0]).toContain('lang="pt-BR"');
  });

  it("leva o botão e o link por escrito ao mesmo endereço", async () => {
    const html = (await render(email)).replace(REACT_MARKER, "");

    expect([...html.matchAll(LINK_TARGET)].map((match) => match[1])).toEqual([
      url,
    ]);
    expect(html).toContain(`abra este link: ${url}</p>`);
  });
});

describe("o aviso de senha diz o que aconteceu", () => {
  it.each([
    [
      "changed",
      "Sua senha foi trocada",
      "A senha da sua conta do Polaris foi trocada.",
    ],
    [
      "set",
      "Sua conta tem uma senha",
      "Uma senha foi adicionada à sua conta do Polaris. Agora você também pode entrar com e-mail e senha.",
    ],
  ] as const)(
    "no título, na prévia e no texto (%s)",
    async (kind, heading, what) => {
      const email = <PasswordNoticeEmail kind={kind} url={url} />;
      const html = await render(email);
      const text = await render(email, { plainText: true });

      expect(HEADING.exec(html)?.[1]).toBe(heading);
      expect(PREVIEW.exec(html)?.[1]).toBe(what);
      expect(text).toContain(`${what} Se não foi você`);
    }
  );
});

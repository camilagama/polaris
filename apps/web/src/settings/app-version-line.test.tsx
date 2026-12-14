import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { NO_PENDING_WORK } from "../pwa/update-model";
import type { UpdateSnapshot } from "../pwa/update-store";
import { AppVersionLineView, versionText } from "./app-version-line";

const CURRENT = {
  activatedAt: Date.parse("2026-10-28T13:00:00.000Z"),
  id: "a1b2c3d4e5f6",
  // 01:30 of the 28th in UTC is still the 27th in São Paulo: the version is named after the São Paulo day
  publishedAt: Date.parse("2026-10-28T01:30:00.000Z"),
  seenAt: null,
  urgent: false,
  workerId: null,
};

const ACTIVATED_DAY = new Date(CURRENT.activatedAt).toLocaleDateString(
  "pt-BR",
  { day: "2-digit", month: "2-digit" }
);
const NAMED_BY_CODE = `Versão a1b2c3 · atualizado em ${ACTIVATED_DAY}`;
const WITH_UPDATED = /^Versão de 27\/10, 22:30 · atualizado em \d{2}\/\d{2}$/;

const snapshot = (change: Partial<UpdateSnapshot> = {}): UpdateSnapshot => ({
  current: CURRENT,
  pending: null,
  swapping: false,
  work: NO_PENDING_WORK,
  ...change,
});
const WAITING = {
  build: null,
  firstSeenAt: 0,
  kind: "waiting",
  urgent: false,
} as const;
const render = (value: UpdateSnapshot) =>
  renderToStaticMarkup(<AppVersionLineView snapshot={value} />);

describe("a linha da versão em Configurações", () => {
  it("diz a versão pelo dia e pela hora da publicação em São Paulo e quando ela entrou neste aparelho, com o começo do id só no title", () => {
    expect(versionText(CURRENT)).toMatch(WITH_UPDATED);
    expect(versionText({ ...CURRENT, activatedAt: null })).toBe(
      "Versão de 27/10, 22:30"
    );
    expect(versionText(null)).toBeNull();
  });

  it("com publishedAt nulo, a linha identifica a build pelo código curto, visível no texto, e diz quando entrou", () => {
    const current = { ...CURRENT, publishedAt: null };
    expect(versionText(current)).toBe(NAMED_BY_CODE);
    const html = render(snapshot({ current }));
    expect(html).toContain(`>${NAMED_BY_CODE}</p>`);
    expect(html).not.toContain("a1b2c3d4e5f6");
    expect(html).not.toContain("Versão atualizada");
    expect(html).not.toContain("title=");
  });

  it("com publishedAt, o ramo normal segue sem o código no texto", () => {
    expect(versionText(CURRENT)).toBe(
      `Versão de 27/10, 22:30 · atualizado em ${ACTIVATED_DAY}`
    );
    expect(versionText(CURRENT)).not.toContain("a1b2c3");
  });

  it("com publishedAt nulo e sem data de entrada, a linha diz o código curto, sem 'atualizado em'", () => {
    const current = { ...CURRENT, activatedAt: null, publishedAt: null };
    expect(versionText(current)).toBe("Versão a1b2c3");
    const html = render(snapshot({ current }));
    expect(html).toContain(">Versão a1b2c3</p>");
    expect(html).not.toContain("não identificada");
    expect(html).not.toContain("title=");
    expect(html).not.toContain("a1b2c3d4e5f6");
  });

  it("com publishedAt e activatedAt nulos, a linha já diz o código, sem esperar a leitura", () => {
    const current = { ...CURRENT, activatedAt: null, publishedAt: null };
    const html = renderToStaticMarkup(
      <AppVersionLineView reading snapshot={snapshot({ current })} />
    );
    expect(html).toContain(">Versão a1b2c3</p>");
    expect(html).not.toContain("invisible");
    expect(html).not.toContain("aria-hidden");
  });

  it("sem build nova, só a versão; sem botão nem link", () => {
    const html = render(snapshot());
    expect(html).toContain("Versão de 27/10, 22:30");
    expect(html).toContain('title="Código a1b2c3"');
    expect(html).not.toContain("(a1b2c3)");
    expect(html).not.toContain("Nova versão");
    expect(html).not.toContain("<button");
    expect(html).not.toContain("<a ");
  });

  it("com build nova esperando, diz que ela entra sozinha quando o app fechar ou ficar parado", () => {
    const html = render(snapshot({ pending: WAITING }));
    expect(html).toContain(
      "Nova versão pronta. Entra sozinha quando você fechar o app ou deixá-lo parado um tempo."
    );
    expect(html).not.toContain("Ver Pendências");
    expect(html).not.toContain("<button");
  });

  it("com registro recusado, a espera é pelas pendências, com o link Ver Pendências", () => {
    const html = render(
      snapshot({ pending: WAITING, work: { ...NO_PENDING_WORK, rejected: 2 } })
    );
    expect(html).toContain(
      "Nova versão pronta. Entra depois que as pendências forem resolvidas."
    );
    expect(html).toContain('href="/attention"');
    expect(html).toContain("Ver Pendências");
    expect(html).not.toContain("Entra sozinha");
  });

  it("sem service worker e sem build esperando, a linha diz que a versão não foi identificada", () => {
    expect(render(snapshot({ current: null }))).toContain(
      "Versão não identificada"
    );
  });
});

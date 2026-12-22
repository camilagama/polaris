import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { LegalLoadFailure } from "../legal/legal-frame";
import {
  EntryAlert,
  EntryScreen,
  GoogleButton,
  PasswordInput,
} from "./entry-ui";
import { NewPasswordField } from "./new-password-field";
import { PAGE_UNAVAILABLE } from "./password-texts";
import { SIGN_IN_TITLE } from "./sign-in-texts";

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

const noop = () => undefined;
const SUPPORT_ANCHOR = /<a[^>]*aria-label="Escrever para o suporte[^>]*>/;
const NO_WRAP = /nowrap|break-keep/;

const field = (value: string, flagged: boolean) =>
  renderToStaticMarkup(
    <NewPasswordField
      error={null}
      flagged={flagged}
      id="nova"
      label="Nova senha"
      name="password"
      onChange={noop}
      onToggle={noop}
      value={value}
      visible={false}
    />
  );

const requirements = (html: string) =>
  html.slice(html.indexOf("<ul"), html.indexOf("</ul>"));

describe("a entrada com um só botão de tinta (ENT-01, ENT-03)", () => {
  const google = (outline: boolean) =>
    renderToStaticMarkup(
      <GoogleButton
        disabled={false}
        onClick={noop}
        outline={outline}
        pending={false}
      />
    );

  it("o botão do Google é de tinta até a senha abrir e de contorno depois", () => {
    expect(google(false)).toContain("bg-primary");
    expect(google(true)).toContain("bg-card");
    expect(google(true)).not.toContain("bg-primary");
  });

  it("o título da entrada não repete a marca", () => {
    expect(SIGN_IN_TITLE).toBe("Entrar");
  });
});

describe("a moldura da entrada (ENT-02, ENT-04, ENT-05, ENT-08)", () => {
  const screen = (props: Partial<Parameters<typeof EntryScreen>[0]> = {}) =>
    renderToStaticMarkup(
      <EntryScreen help title="Entrar" {...props}>
        <p>corpo</p>
      </EntryScreen>
    );

  it("o painel da arte é mais fundo que a página, arredondado, a 12 px, com o desenho no centro", () => {
    const markup = screen();
    const art = markup.slice(markup.indexOf("data-entry-art") - 400);
    expect(art).toContain("bg-sidebar");
    expect(art).toContain("lg:justify-center");
    expect(art).not.toContain("lg:justify-start");
    expect(art).not.toContain("lg:pt-24");
    const at = markup.indexOf("data-entry-art");
    const panel = markup.slice(
      markup.lastIndexOf("<", at),
      markup.indexOf(">", at) + 1
    );
    expect(panel).toContain("rounded-xl");
    expect(panel).toContain("lg:m-3");
  });

  it("a ajuda e os links legais ficam 24 px sob o cartão, a ajuda 16 px acima dos legais, e não presos ao pé da janela", () => {
    const markup = screen();
    expect(markup).not.toContain("mt-auto");
    expect(markup).toContain(
      '<div class="mt-6 flex flex-col gap-4 touch:gap-7">'
    );
    expect(markup).toContain("block select-text break-words");
  });

  it("enquanto o cartão não tem o conteúdo final, a ajuda e os legais esperam", () => {
    const markup = screen({ settling: true });
    expect(markup).not.toContain("Precisa de ajuda?");
    expect(markup).not.toContain("Termos de Uso");
  });

  it("o título é o h1 da escala em toda a moldura, a 24 px da marca", () => {
    const markup = screen();
    expect(markup).toContain("text-title");
    expect(markup).not.toContain('text-heading">Entrar');
    expect(markup).toContain('<div class="mt-2 grid gap-1"><h1');
  });

  it("o link do e-mail quebra dentro da largura do cartão em vez de passar dela (classe, não medida)", () => {
    const markup = renderToStaticMarkup(
      <EntryScreen help title="Entrar">
        <p>corpo</p>
      </EntryScreen>
    );
    const anchor = markup.match(SUPPORT_ANCHOR)?.[0] ?? "";
    expect(anchor).toContain("break-words");
    expect(anchor).not.toMatch(NO_WRAP);
  });

  it("o texto da ajuda continua com um espaço antes do e-mail, que está em linha própria", () => {
    expect(screen()).toContain("Escreva para <a");
  });
});

describe("o aviso de erro da entrada (ENT-06, ENT-20)", () => {
  it("não leva o anel de foco e não deixa uma palavra sozinha na última linha", () => {
    const markup = renderToStaticMarkup(<EntryAlert>Falhou.</EntryAlert>);
    expect(markup).toContain("outline-none");
    expect(markup).not.toContain("focus-ring");
    expect(markup).toContain("text-pretty");
  });

  it("a falha de abrir a página diz uma frase só, no cartão estreito e sem a arte", () => {
    expect(PAGE_UNAVAILABLE).toBe("Não foi possível abrir esta página.");
    const markup = renderToStaticMarkup(
      <LegalLoadFailure document="terms" offline={false} onRetry={noop} />
    );
    expect(markup).not.toContain("68ch");
    expect(markup).not.toContain("data-entry-art");
    expect(markup).toContain("max-w-[23.75rem]");
  });
});

describe("os requisitos da senha nova (ENT-09, ENT-10, ENT-11)", () => {
  it("antes de digitar é um ponto neutro, nunca um X", () => {
    const list = requirements(field("", false));
    expect(list).toContain("data-requirement-dot");
    expect(list).toContain("size-1.5 rounded-full bg-muted-foreground");
    expect(list).not.toContain("lucide-circle");
    expect(list).not.toContain("lucide-x");
  });

  it("o X só vem depois de tentar enviar, e o item recomendado nunca o leva", () => {
    const list = requirements(field("", true));
    const x = list.match(/lucide-x/g) ?? [];
    expect(x).toHaveLength(4);
    expect(list.split("<li")[5]).not.toContain("lucide-x");
  });

  it("o requisito atendido leva o visto", () => {
    const list = requirements(field("Senha-Forte-2026!", false));
    expect(list).not.toContain("data-requirement-dot");
    expect(list).toContain("lucide-check");
  });

  it("as barras vazias usam o tom de borda visível e o texto só pesa quando há nível", () => {
    const empty = field("", false);
    expect(empty).toContain("bg-input");
    expect(empty).not.toContain('class="h-1 flex-1 rounded-full bg-muted"');
    const level0 = empty.slice(empty.indexOf("-strength"));
    expect(level0.slice(0, 200)).not.toContain("font-medium");
    const strong = field("Senha-Forte-2026!", false);
    expect(strong.slice(strong.indexOf("-strength") - 200)).toContain(
      "font-medium"
    );
  });
});

describe("a ação ao lado do rótulo da senha (ENT-07)", () => {
  it("a ação fica na linha do rótulo, mas depois do campo na ordem do DOM (o Tab vai do e-mail à senha)", () => {
    const markup = renderToStaticMarkup(
      <PasswordInput
        autoComplete="current-password"
        error={null}
        id="senha"
        label="Senha"
        labelAction={<a href="/esqueci-a-senha">Esqueci a senha</a>}
        name="password"
        onChange={noop}
        onToggle={noop}
        value=""
        visible={false}
      />
    );
    expect(markup.indexOf("Esqueci a senha")).toBeGreaterThan(
      markup.indexOf("<input")
    );
    expect(markup).toContain("absolute top-0 right-0");
  });
});

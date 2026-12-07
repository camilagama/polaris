import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  FORM_BODY_CLASS,
  FORM_CLOSE_CLASS,
  FORM_DESCRIPTION_CLASS,
  FORM_ELEMENT_CLASS,
  FORM_FOOTER_CLASS,
  FORM_HEADER_CLASS,
  FORM_POPUP_CLASS,
  followVisualViewport,
  SMALL_FOOTER_CLASS,
  SMALL_POPUP_CLASS,
} from "../src/ui/dialog-layout";
import { braceRanges, jsxTagEnd } from "./jsx-tag-end";

/**
 * The form layout of the Dialog, read as classes: a Base UI dialog renders in a portal, which the server renderer of
 * these tests does not draw, so what the person sees (the whole screen, the fixed header and footer, the scroll, the
 * focus, Esc, the title) is measured in the browser, in `e2e-pwa/ui-dialog-form.e2e.ts`. Here: the contract of the
 * classes, and that `dialog.tsx` keeps the small dialog as it was.
 */
const classes = (value: string) => value.split(" ");
const dialogSource = readFileSync(
  new URL("../src/ui/dialog.tsx", import.meta.url),
  "utf8"
);

describe("Dialog, layout de formulário", () => {
  it("é a tela inteira abaixo de 760 px e um diálogo central de 44 rem a partir daí", () => {
    const popup = classes(FORM_POPUP_CLASS);
    // the whole screen below `md` (760 px): both sides, from the top, as tall as the visible part
    expect(popup).toContain("max-md:inset-x-0");
    expect(popup).toContain("max-md:top-[var(--dialog-top,0px)]");
    expect(popup).toContain("max-md:h-[var(--dialog-height,100dvh)]");
    // centred and wide from `md`, never taller than the window
    expect(popup).toContain("md:max-w-[44rem]");
    expect(popup).toContain("md:max-h-[calc(100dvh-4rem)]");
    expect(popup).toContain("md:-translate-x-1/2");
    expect(popup).toContain("md:-translate-y-1/2");
    // a column that cuts what overflows: the body is the part that scrolls
    expect(popup).toContain("flex-col");
    expect(popup).toContain("overflow-hidden");
    // never `100vh` (it ignores the browser bars), never a screen height set in pixels
    expect(FORM_POPUP_CLASS).not.toContain("100vh");
    expect(FORM_POPUP_CLASS).not.toContain("h-screen");
  });

  it("só o meio rola, e o cabeçalho e o rodapé não encolhem", () => {
    expect(classes(FORM_BODY_CLASS)).toEqual(
      expect.arrayContaining([
        "min-h-0",
        "flex-1",
        "overflow-y-auto",
        "overflow-x-hidden",
        "overscroll-contain",
      ])
    );
    expect(classes(FORM_HEADER_CLASS)).toContain("shrink-0");
    expect(classes(FORM_FOOTER_CLASS)).toContain("shrink-0");
    // the form that wraps them is the column that lets the body take what is left
    expect(classes(FORM_ELEMENT_CLASS)).toEqual(
      expect.arrayContaining(["flex", "flex-col", "flex-1", "min-h-0"])
    );
  });

  it("respeita a área segura do iPhone nos quatro lados", () => {
    expect(FORM_HEADER_CLASS).toContain("env(safe-area-inset-top)");
    expect(FORM_FOOTER_CLASS).toContain("env(safe-area-inset-bottom)");
    for (const side of ["left", "right"]) {
      expect(FORM_BODY_CLASS).toContain(`env(safe-area-inset-${side})`);
      expect(FORM_FOOTER_CLASS).toContain(`env(safe-area-inset-${side})`);
    }
    // the close button keeps off the notch too
    expect(FORM_CLOSE_CLASS).toContain("env(safe-area-inset-top)");
  });

  it("empilha o rodapé no celular com o botão principal no alto, e o põe em linha a partir de 760 px", () => {
    const footer = classes(FORM_FOOTER_CLASS);
    // the main button is last in the order: reversed, it is on top, with the way out under it
    expect(footer).toContain("flex-col-reverse");
    // and side by side from `md`, the way out first and the main button at the right
    expect(footer).toContain("md:flex-row");
    expect(footer).toContain("md:justify-end");
  });

  it("os dois layouts seguem a parte visível da tela, e o diálogo pequeno fica como era", () => {
    expect(dialogSource).toContain("ref={followVisualViewport}");
    expect(dialogSource).toContain('layout = "dialog"');
    expect(dialogSource).toContain("SMALL_POPUP_CLASS");
    expect(dialogSource).toContain("SMALL_FOOTER_CLASS");
  });
});

class FakeViewport {
  height = 700;
  offsetTop = 0;
  readonly listeners = new Map<string, Set<() => void>>();
  addEventListener(type: string, listener: () => void) {
    const set = this.listeners.get(type) ?? new Set();
    set.add(listener);
    this.listeners.set(type, set);
  }
  removeEventListener(type: string, listener: () => void) {
    this.listeners.get(type)?.delete(listener);
  }
  fire(type: string) {
    for (const listener of this.listeners.get(type) ?? []) {
      listener();
    }
  }
  count() {
    return [...this.listeners.values()].reduce((sum, set) => sum + set.size, 0);
  }
}

const fakePopup = () => {
  const values = new Map<string, string>();
  const listeners = new Map<string, Set<() => void>>();
  const active = { matches: (_selector: string) => false };
  const popup = {
    addEventListener: (type: string, listener: () => void) => {
      const set = listeners.get(type) ?? new Set();
      set.add(listener);
      listeners.set(type, set);
    },
    ownerDocument: { activeElement: active },
    removeEventListener: (type: string, listener: () => void) => {
      listeners.get(type)?.delete(listener);
    },
    scrollTop: 0,
    style: {
      setProperty: (name: string, value: string) => values.set(name, value),
    },
  };
  const fire = (type: string) => {
    for (const listener of listeners.get(type) ?? []) {
      listener();
    }
  };
  const count = () =>
    [...listeners.values()].reduce((sum, set) => sum + set.size, 0);
  return {
    active,
    count,
    fire,
    popup: popup as unknown as HTMLElement,
    scroll: popup,
    values,
  };
};

function stubFrames() {
  vi.stubGlobal("requestAnimationFrame", (callback: () => void) =>
    setTimeout(callback, 16)
  );
  vi.stubGlobal("cancelAnimationFrame", (id: number) =>
    clearTimeout(id as unknown as NodeJS.Timeout)
  );
}

describe("Dialog, segue a janela visível (teclado aberto)", () => {
  beforeEach(stubFrames);

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("grava altura, topo e centro da parte visível, de novo a cada resize e scroll, e solta os ouvintes", () => {
    const viewport = new FakeViewport();
    vi.stubGlobal("window", { visualViewport: viewport });
    const { popup, values } = fakePopup();
    const cleanup = followVisualViewport(popup);
    expect(values.get("--dialog-height")).toBe("700px");
    expect(values.get("--dialog-top")).toBe("0px");
    expect(values.get("--dialog-center")).toBe("350px");
    viewport.height = 300;
    viewport.fire("resize");
    expect(values.get("--dialog-height")).toBe("300px");
    expect(values.get("--dialog-center")).toBe("150px");
    viewport.offsetTop = 40;
    viewport.fire("scroll");
    expect(values.get("--dialog-top")).toBe("40px");
    expect(values.get("--dialog-center")).toBe("190px");
    expect(viewport.count()).toBe(2);
    cleanup?.();
    expect(viewport.count()).toBe(0);
  });

  it("sem visualViewport só mantém a abertura no topo, e sem popup não faz nada", () => {
    vi.stubGlobal("window", {});
    const { count, popup } = fakePopup();
    const cleanup = followVisualViewport(popup);
    expect(count()).toBeGreaterThan(0);
    cleanup?.();
    expect(count()).toBe(0);
    vi.stubGlobal("window", { visualViewport: new FakeViewport() });
    expect(followVisualViewport(null)).toBeUndefined();
  });

  it.each(["keydown", "pointerdown", "touchstart", "wheel"])(
    "devolve ao topo a rolagem que o foco inicial causou, até %s",
    (touch) => {
      vi.stubGlobal("window", {});
      const { count, fire, popup, scroll } = fakePopup();
      const cleanup = followVisualViewport(popup);
      scroll.scrollTop = 29;
      fire("scroll");
      expect(scroll.scrollTop).toBe(0);
      fire(touch);
      scroll.scrollTop = 29;
      fire("scroll");
      expect(scroll.scrollTop).toBe(29);
      cleanup?.();
      expect(count()).toBe(0);
    }
  );

  it("passado o prazo da abertura, a rolagem sem nenhum gesto fica onde está", () => {
    vi.useFakeTimers();
    vi.stubGlobal("window", {});
    const { count, fire, popup, scroll } = fakePopup();
    const cleanup = followVisualViewport(popup);
    vi.advanceTimersByTime(399);
    scroll.scrollTop = 29;
    fire("scroll");
    expect(scroll.scrollTop).toBe(0);
    vi.advanceTimersByTime(1);
    scroll.scrollTop = 29;
    fire("scroll");
    expect(scroll.scrollTop).toBe(0);
    vi.advanceTimersByTime(16);
    scroll.scrollTop = 29;
    fire("scroll");
    expect(scroll.scrollTop).toBe(29);
    cleanup?.();
    expect(count()).toBe(0);
  });

  it("fechar o diálogo antes do prazo, ou no quadro que o solta, cancela o temporizador", () => {
    vi.useFakeTimers();
    vi.stubGlobal("window", {});
    const { popup } = fakePopup();
    followVisualViewport(popup)?.();
    expect(vi.getTimerCount()).toBe(0);
    const late = followVisualViewport(popup);
    vi.advanceTimersByTime(400);
    expect(vi.getTimerCount()).toBe(1);
    late?.();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("não devolve ao topo a rolagem que levou o foco a um campo", () => {
    vi.stubGlobal("window", {});
    const { active, fire, popup, scroll } = fakePopup();
    active.matches = (selector: string) => selector.includes("textarea");
    const again = followVisualViewport(popup);
    scroll.scrollTop = 29;
    fire("scroll");
    expect(scroll.scrollTop).toBe(29);
    again?.();
  });
});

describe("Dialog, layout pequeno", () => {
  it("mantém a caixa de sempre: central, 24 rem, anel e sombra, rodapé em tira", () => {
    const popup = classes(SMALL_POPUP_CLASS);
    expect(popup).toEqual(
      expect.arrayContaining([
        "fixed",
        "top-[var(--dialog-center,50%)]",
        "left-1/2",
        "z-50",
        "grid",
        "w-full",
        "max-w-[calc(100%-2rem)]",
        "-translate-x-1/2",
        "-translate-y-1/2",
        "gap-4",
        "rounded-xl",
        "bg-popover",
        "p-4",
        "shadow-lg",
        "outline-none",
        "ring-1",
        "ring-foreground/[0.06]",
        "sm:max-w-sm",
      ])
    );
    expect(SMALL_FOOTER_CLASS).toBe(
      "-mx-4 -mb-4 flex-col-reverse gap-3 rounded-b-xl border-t bg-muted/50 p-4 sm:flex-row sm:justify-end"
    );
  });

  it("rola inteiro quando passa da parte visível da janela, sem passar a rolagem à página", () => {
    const popup = classes(SMALL_POPUP_CLASS);
    expect(popup).toContain("max-h-[calc(var(--dialog-height,100dvh)-2rem)]");
    expect(popup).toContain("overflow-y-auto");
    expect(popup).toContain("overflow-x-hidden");
    expect(popup).toContain("overscroll-contain");
    // no fixed footer: nothing in the small layout is a flex column that keeps a part still
    expect(popup).not.toContain("flex-col");
    expect(popup).not.toContain("overflow-hidden");
    expect(SMALL_FOOTER_CLASS).not.toContain("sticky");
    expect(SMALL_FOOTER_CLASS).not.toContain("shrink-0");
    expect(SMALL_POPUP_CLASS).not.toContain("100vh");
  });
});

const SRC = fileURLToPath(new URL("../src", import.meta.url));
const FOOTER_EXCLUDED_FOLDERS = ["offline-poc/", "server/", "ui-gallery/"];
const FOOTER_TEST_FILE = /\.(?:test|spec)\.tsx?$/;
const FOOTER_OPEN = /<DialogFooter\s/g;
const CLASS_NAME_ATTRIBUTE = /\bclassName\s*=/;
const SPREAD_ATTRIBUTE = /^\{\s*\.\.\./;

interface FooterUses {
  classNames: number;
  spreads: number;
}

/**
 * The attributes of one `<DialogFooter ...>` tag at its own level, as a text where each `{...}` is kept whole and each
 * string value is blanked: a `className=` inside a string (`title="className="`) or inside an expression
 * (`render={<div className="x" />}`) is not the footer's own.
 */
function footerOwnAttributes(tag: string): string[] {
  const closes = new Map(
    braceRanges(tag).map(([open, close]) => [open, close])
  );
  const attributes: string[] = [];
  let level = "";
  let cursor = 0;
  while (cursor < tag.length) {
    const ch = tag[cursor] ?? "";
    const close = closes.get(cursor);
    if (ch === "{" && close !== undefined) {
      attributes.push(tag.slice(cursor, close + 1));
      level += " ";
      cursor = close + 1;
    } else if (ch === '"' || ch === "'") {
      const end = tag.indexOf(ch, cursor + 1);
      level += " ";
      cursor = end === -1 ? tag.length : end + 1;
    } else {
      level += ch;
      cursor += 1;
    }
  }
  return [level, ...attributes];
}

function footerUses(source: string): FooterUses {
  const uses: FooterUses = { classNames: 0, spreads: 0 };
  for (const open of source.matchAll(FOOTER_OPEN)) {
    const from = open.index + "<DialogFooter".length;
    const tag = source.slice(open.index, jsxTagEnd(source, from) + 1);
    const [level = "", ...expressions] = footerOwnAttributes(tag);
    if (CLASS_NAME_ATTRIBUTE.test(level)) {
      uses.classNames += 1;
    }
    if (expressions.some((expression) => SPREAD_ATTRIBUTE.test(expression))) {
      uses.spreads += 1;
    }
  }
  return uses;
}

interface PendingFooter {
  count: number;
  path: string;
  reason: string;
}

const PENDENTES: readonly PendingFooter[] = [];

function footerSources(directory: string): string[] {
  const entries = readdirSync(directory, { withFileTypes: true });
  return entries
    .sort((a, b) => a.name.localeCompare(b.name, "en"))
    .flatMap((entry) => {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) {
        return footerSources(path);
      }
      return entry.name.endsWith(".tsx") && !FOOTER_TEST_FILE.test(entry.name)
        ? [path]
        : [];
    });
}

function footersByFile(root: string): Record<string, FooterUses> {
  const found: Record<string, FooterUses> = {};
  for (const path of footerSources(root)) {
    const name = relative(root, path).split(sep).join("/");
    if (FOOTER_EXCLUDED_FOLDERS.some((folder) => name.startsWith(folder))) {
      continue;
    }
    const uses = footerUses(readFileSync(path, "utf8"));
    if (uses.classNames > 0 || uses.spreads > 0) {
      found[name] = uses;
    }
  }
  return found;
}

/**
 * `{...props}` on the footer is refused, not listed: the spread may carry a `className` the rule cannot see, and no
 * screen spreads into the footer today, so the way out is to pass the props the footer takes one by one.
 */
function footerProblems(
  root: string,
  pending: readonly PendingFooter[]
): string[] {
  const found = footersByFile(root);
  const listed = new Map(pending.map((entry) => [entry.path, entry.count]));
  return [
    ...Object.entries(found)
      .filter(
        ([path, uses]) =>
          uses.classNames > 0 && listed.get(path) !== uses.classNames
      )
      .map(
        ([path, uses]) =>
          `${path}: ${uses.classNames} <DialogFooter className=…> (a lista PENDENTES tem ${listed.get(path) ?? 0})`
      ),
    ...Object.entries(found)
      .filter(([, uses]) => uses.spreads > 0)
      .map(
        ([path, uses]) =>
          `${path}: ${uses.spreads} <DialogFooter {...props}> (o espalhamento pode levar className; passe as props uma a uma)`
      ),
    ...pending
      .filter((entry) => !((found[entry.path]?.classNames ?? 0) > 0))
      .map(
        (entry) =>
          `${entry.path}: já está limpo, tire da lista PENDENTES (${entry.reason})`
      ),
  ];
}

const plantedFooters = mkdtempSync(join(tmpdir(), "dialog-footer-"));
afterAll(() => rmSync(plantedFooters, { force: true, recursive: true }));

function plantFooters(files: Record<string, string>): string {
  const root = mkdtempSync(join(plantedFooters, "src-"));
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  return root;
}

describe("DialogFooter usa o espaço do padrão", () => {
  it("nenhuma tela passa className ao DialogFooter, fora os pendentes", () => {
    expect(footerProblems(SRC, PENDENTES)).toEqual([]);
  });

  it("a lista PENDENTES está vazia: nenhuma tela é exceção", () => {
    expect(PENDENTES).toEqual([]);
  });

  it("varre a árvore inteira de src e deixa de fora só a galeria, o laboratório e o servidor", () => {
    expect(FOOTER_EXCLUDED_FOLDERS).toEqual([
      "offline-poc/",
      "server/",
      "ui-gallery/",
    ]);
    expect(footerSources(SRC).length).toBeGreaterThan(250);
  });

  it("plant: um className no rodapé reprova, e o rodapé nu passa", () => {
    const dirty = plantFooters({
      "sales/deep/new-dialog.tsx":
        'export const A = () => <DialogFooter className="gap-2"><Button /></DialogFooter>;',
    });
    expect(footerProblems(dirty, [])).toEqual([
      "sales/deep/new-dialog.tsx: 1 <DialogFooter className=…> (a lista PENDENTES tem 0)",
    ]);
    const clean = plantFooters({
      "sales/deep/new-dialog.tsx":
        "export const A = () => <DialogFooter><Button /></DialogFooter>;",
    });
    expect(footerProblems(clean, [])).toEqual([]);
  });

  it("plant: o className em outra linha e em outro tipo de rodapé também reprova", () => {
    const root = plantFooters({
      "customers/form.tsx":
        'export const A = () => (\n  <DialogFooter\n    onClick={() => 1}\n    className="mt-2"\n  >x</DialogFooter>\n);',
    });
    expect(footerProblems(root, [])).toEqual([
      "customers/form.tsx: 1 <DialogFooter className=…> (a lista PENDENTES tem 0)",
    ]);
  });

  it("plant: um > dentro de uma prop antes do className não esconde o desvio", () => {
    const root = plantFooters({
      "sales/compare.tsx":
        'export const A = (p: { a: number }) => <DialogFooter disabled={p.a > 1} className="gap-2" />;',
    });
    expect(footerProblems(root, [])).toEqual([
      "sales/compare.tsx: 1 <DialogFooter className=…> (a lista PENDENTES tem 0)",
    ]);
  });

  it("plant: um > dentro de uma string de atributo antes do className não corta a leitura", () => {
    const root = plantFooters({
      "sales/title-template.tsx":
        'export const A = () => <DialogFooter title={`a > b`} className="gap-2" />;',
      "sales/title.tsx":
        'export const A = () => <DialogFooter title="a > b" className="gap-2" />;',
    });
    expect(footerProblems(root, [])).toEqual([
      "sales/title-template.tsx: 1 <DialogFooter className=…> (a lista PENDENTES tem 0)",
      "sales/title.tsx: 1 <DialogFooter className=…> (a lista PENDENTES tem 0)",
    ]);
  });

  it("plant: className dentro de uma string ou de uma expressão do atributo não é do rodapé", () => {
    const root = plantFooters({
      "sales/inner.tsx":
        'export const A = () => <><DialogFooter title="className=" /><DialogFooter title="a > b" render={<div className="x" />} /></>;',
    });
    expect(footerProblems(root, [])).toEqual([]);
  });

  it("plant: {...props} no rodapé reprova com o motivo, com ou sem > numa string antes", () => {
    const root = plantFooters({
      "sales/spread-multiline.tsx":
        "export const A = (p: object) => (\n  <DialogFooter\n    {...p}\n  />\n);",
      "sales/spread.tsx":
        'export const A = (p: object) => <DialogFooter title="a > b" {...p} />;',
    });
    expect(footerProblems(root, [])).toEqual([
      "sales/spread-multiline.tsx: 1 <DialogFooter {...props}> (o espalhamento pode levar className; passe as props uma a uma)",
      "sales/spread.tsx: 1 <DialogFooter {...props}> (o espalhamento pode levar className; passe as props uma a uma)",
    ]);
  });

  it("plant: um espalhamento comum em outro componente ou dentro de uma expressão não reprova", () => {
    const root = plantFooters({
      "sales/other.tsx":
        "export const A = (p: object) => <><DialogHeader {...p} /><DialogFooter render={<div {...p} />} /></>;",
    });
    expect(footerProblems(root, [])).toEqual([]);
  });

  it("plant: arquivo de teste, galeria e servidor não entram na varredura", () => {
    const root = plantFooters({
      "sales/x.test.tsx": '<DialogFooter className="gap-2" />',
      "server/mail.tsx": '<DialogFooter className="gap-2" />',
      "ui-gallery/g.tsx": '<DialogFooter className="gap-2" />',
    });
    expect(footerProblems(root, [])).toEqual([]);
  });

  it("plant: arquivo que já foi limpo reprova até sair da lista PENDENTES", () => {
    const root = plantFooters({
      "sales/cleaned.tsx": "export const A = () => <DialogFooter />;",
    });
    expect(
      footerProblems(root, [
        { count: 1, path: "sales/cleaned.tsx", reason: "t0000" },
      ])
    ).toEqual([
      "sales/cleaned.tsx: já está limpo, tire da lista PENDENTES (t0000)",
    ]);
  });

  it("plant: mais usos do que a lista aceita reprova", () => {
    const root = plantFooters({
      "sales/more.tsx":
        '<DialogFooter className="a" /><DialogFooter className="b" />',
    });
    expect(
      footerProblems(root, [
        { count: 1, path: "sales/more.tsx", reason: "t0000" },
      ])
    ).toEqual([
      "sales/more.tsx: 2 <DialogFooter className=…> (a lista PENDENTES tem 1)",
    ]);
  });
});

describe("teto do cabeçalho do formulário", () => {
  it("o cabeçalho tem teto de 40% da janela visível só abaixo de 760 px", () => {
    expect(FORM_HEADER_CLASS).toContain(
      "max-md:max-h-[calc(var(--dialog-height,100dvh)*0.4)]"
    );
    expect(
      classes(FORM_HEADER_CLASS).some((name) => name.startsWith("max-h-"))
    ).toBe(false);
    expect(
      classes(FORM_HEADER_CLASS).some((name) => name.startsWith("md:max-h-"))
    ).toBe(false);
  });

  it("a descrição é o que rola, e o título não encolhe", () => {
    expect(classes(FORM_DESCRIPTION_CLASS)).toEqual(
      expect.arrayContaining([
        "max-md:min-h-0",
        "max-md:overflow-y-auto",
        "max-md:overscroll-contain",
      ])
    );
    expect(
      classes(FORM_DESCRIPTION_CLASS).filter(
        (name) => name === "min-h-0" || name.startsWith("overflow-")
      )
    ).toEqual([]);
    expect(FORM_HEADER_CLASS).not.toContain("overflow");
  });

  it("dialog.tsx põe a classe só na descrição do formulário e a torna foco e região só quando rola", () => {
    const source = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "../src/ui/dialog.tsx"),
      "utf8"
    );
    expect(source).toContain("isForm && FORM_DESCRIPTION_CLASS");
    expect(source).toContain('role: "region"');
    expect(source).toContain("tabIndex: 0");
    expect(source).toContain("scrolls");
  });
});

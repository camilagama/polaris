import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * DESIGN.md: the "Sem conexão." notice of the screens that keep working from the device is the `OfflineNotice` piece
 * (`app-shell/offline-notice.tsx`), which fixes the title, the tone and the icon. The rule reads the `.tsx` of `src/`
 * (tests, the gallery, the offline lab and `server/` excluded) and fails on `<AlertTitle>Sem conexão.</AlertTitle>`
 * (line breaks and spaces between the tags allowed) or on `title="Sem conexão."` (also as `title={"Sem conexão."}`) in
 * a file that is neither the piece nor in `PENDENTES`.
 *
 * `PENDENTES` is the closed list of the files that still write it by hand, with the count and the reason; it only
 * shrinks. An entry whose file no longer writes it as many times, or is gone, fails too.
 *
 * `tryNow` adds the "Tentar agora" button, which is only right where the strip of the shell is covered by a modal
 * veil, so the person has no other button to try the connection; on a screen the strip stays visible and a second
 * button would duplicate it. A covered strip is necessary but not enough: the product dialog also covers it when
 * creating a product, which keeps working offline and needs no button, so it passes `tryNow={editing}`. The rule lets
 * only `TRY_NOW_USERS` (the product dialog) pass the prop, in any form (`tryNow`, `tryNow={editing}`); that the
 * creation shows no button is checked by the product dialog e2e.
 */
const web = fileURLToPath(new URL("..", import.meta.url));
const SRC = join(web, "src");

const PIECE = "src/app-shell/offline-notice.tsx";

interface Pending {
  count: number;
  file: string;
  reason: string;
}

export const PENDENTES: readonly Pending[] = [];

const TSX = /\.tsx$/;
const TEST_FILE = /\.test\.tsx$/;
const EXCLUDED_DIRS = ["ui-gallery", "offline-poc", "server"];
const COMMENT = /\/\*[\s\S]*?\*\/|(?:^|\s)\/\/[^\n]*/gm;
const TITLE =
  /<AlertTitle\b[^>]*>\s*Sem conexão\.\s*<\/AlertTitle>|\stitle=(?:"Sem conexão\."|\{\s*"Sem conexão\."\s*\})/g;

const blankComments = (text: string) =>
  text.replace(COMMENT, (part) => part.replace(/[^\n]/g, " "));

export const titleCount = (source: string): number =>
  blankComments(source).match(TITLE)?.length ?? 0;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      return EXCLUDED_DIRS.includes(name) ? [] : sourceFiles(path);
    }
    return TSX.test(name) && !TEST_FILE.test(name) ? [path] : [];
  });
}

const sources = sourceFiles(SRC)
  .map((path) => ({
    file: relative(web, path).replaceAll("\\", "/"),
    text: readFileSync(path, "utf8"),
  }))
  .sort((a, b) => a.file.localeCompare(b.file));

const TRY_NOW_USERS = ["src/catalog/product-dialog.tsx"];
const TRY_NOW_PROP = /<OfflineNotice\b(?:[^<>{}]|\{[^{}]*\})*?\stryNow\b/;

/** The files that pass `tryNow` to the piece: only the product dialog, whose veil covers the strip of the shell. */
export const tryNowUsers = (
  entries: readonly { file: string; text: string }[]
): string[] =>
  entries
    .filter((entry) => TRY_NOW_PROP.test(blankComments(entry.text)))
    .map((entry) => entry.file);

/** What is wrong between the closed list and the files: the title written by hand off the list, stale or wrong-count entries, empty reasons, order. */
export function noticeProblems(
  pending: readonly Pending[],
  entries: readonly { file: string; text: string }[]
): string[] {
  const counts = new Map(
    entries
      .filter((entry) => entry.file !== PIECE)
      .map((entry) => [entry.file, titleCount(entry.text)] as const)
  );
  const listed = new Map(pending.map((entry) => [entry.file, entry.count]));
  const files = pending.map((entry) => entry.file);
  return [
    ...[...counts]
      .filter(([file, count]) => count > 0 && !listed.has(file))
      .map(
        ([file]) =>
          `${file}: escreve o título "Sem conexão." à mão; o aviso "Sem conexão." das telas que seguem sem rede é <OfflineNotice> (app-shell/offline-notice.tsx)`
      ),
    ...pending
      .filter((entry) => (counts.get(entry.file) ?? 0) !== entry.count)
      .map(
        (entry) =>
          `${entry.file}: entrada de PENDENTES diz ${entry.count} título(s) e o arquivo tem ${counts.get(entry.file) ?? 0} (ou não existe); ajuste ou tire-a da lista`
      ),
    ...pending
      .filter((entry) => entry.reason.trim() === "")
      .map((entry) => `${entry.file}: entrada de PENDENTES sem motivo`),
    ...(files.every(
      (file, index) => index === 0 || (files[index - 1] ?? "") < file
    )
      ? []
      : ["PENDENTES fora de ordem ou com repetição"]),
  ];
}

describe("aviso Sem conexão. (OfflineNotice)", () => {
  it("nenhum arquivo de src/ escreve o título à mão e PENDENTES é exata", () => {
    expect(noticeProblems(PENDENTES, sources)).toEqual([]);
  });

  it("lê a árvore: a peça existe e escreve o título, e a importação e o diálogo do produto a usam", () => {
    const byFile = new Map(sources.map((entry) => [entry.file, entry.text]));
    expect(titleCount(byFile.get(PIECE) ?? "")).toBe(1);
    expect(
      byFile.get("src/catalog/product-import/product-import-dialog.tsx")
    ).toContain("<OfflineNotice");
    expect(byFile.get("src/catalog/product-dialog.tsx")).toContain(
      "<OfflineNotice"
    );
  });
});

describe("tryNow do aviso", () => {
  it("só o diálogo do produto passa tryNow", () => {
    expect(tryNowUsers(sources)).toEqual(TRY_NOW_USERS);
  });

  it("controle plantado: acha a prop em outra tela, em linha própria, depois de uma prop entre chaves (com `>` dentro), e ignora comentário e a peça sem a prop", () => {
    const fresh = "src/x/new.tsx";
    expect(
      tryNowUsers([
        { file: fresh, text: "<OfflineNotice tryNow>x</OfflineNotice>" },
      ])
    ).toEqual([fresh]);
    expect(
      tryNowUsers([
        { file: fresh, text: '<OfflineNotice\n  id="a"\n  tryNow={!isNew}\n>' },
      ])
    ).toEqual([fresh]);
    expect(
      tryNowUsers([
        { file: fresh, text: "<OfflineNotice id={OFFLINE_NOTICE_ID} tryNow>" },
      ])
    ).toEqual([fresh]);
    expect(
      tryNowUsers([
        {
          file: fresh,
          text: "<OfflineNotice id={x} onClick={() => a} tryNow>",
        },
      ])
    ).toEqual([fresh]);
    expect(
      tryNowUsers([
        {
          file: fresh,
          text: '// <OfflineNotice tryNow>\n<OfflineNotice id="a">',
        },
      ])
    ).toEqual([]);
  });
});

describe("controle plantado da regra do aviso", () => {
  const written = `<Alert variant="warning"><AlertTitle>Sem conexão.</AlertTitle></Alert>`;
  const fresh = "src/x/new.tsx";

  it("reprova o título num arquivo novo e nomeia o arquivo", () => {
    const problems = noticeProblems([], [{ file: fresh, text: written }]);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(fresh);
    expect(problems[0]).toContain("<OfflineNotice>");
  });

  it("reprova o título com quebra de linha e espaços entre as marcas", () => {
    const wrapped = "<AlertTitle>\n  Sem conexão.\n</AlertTitle>";
    expect(noticeProblems([], [{ file: fresh, text: wrapped }])).toHaveLength(
      1
    );
  });

  it("reprova o título numa marca com atributos", () => {
    const withClass = '<AlertTitle className="x">Sem conexão.</AlertTitle>';
    expect(noticeProblems([], [{ file: fresh, text: withClass }])).toHaveLength(
      1
    );
  });

  it("aceita <OfflineNotice> e o título na própria peça", () => {
    expect(
      noticeProblems(
        [],
        [{ file: fresh, text: "<OfflineNotice>Texto.</OfflineNotice>" }]
      )
    ).toEqual([]);
    expect(noticeProblems([], [{ file: PIECE, text: written }])).toEqual([]);
  });

  it("reprova o título escrito como title= do ResultAlert, com aspas ou entre chaves", () => {
    for (const text of [
      '<ResultAlert title="Sem conexão." tone="offline">x</ResultAlert>',
      '<ResultAlert title={"Sem conexão."} tone="offline">x</ResultAlert>',
      '<ResultAlert\n  title="Sem conexão."\n  tone="offline"\n>x</ResultAlert>',
    ]) {
      expect(noticeProblems([], [{ file: fresh, text }])).toHaveLength(1);
    }
    expect(
      noticeProblems(
        [],
        [
          {
            file: PIECE,
            text: '<ResultAlert title="Sem conexão." tone="offline">x</ResultAlert>',
          },
        ]
      )
    ).toEqual([]);
  });

  it("não lê comentário nem outro título", () => {
    expect(titleCount("// <AlertTitle>Sem conexão.</AlertTitle>")).toBe(0);
    expect(titleCount('// <ResultAlert title="Sem conexão.">')).toBe(0);
    expect(
      titleCount("<AlertTitle>Sem contato com o Polaris.</AlertTitle>")
    ).toBe(0);
    expect(titleCount('<ResultAlert title="Sem contato com o Polaris.">')).toBe(
      0
    );
  });

  it("reprova a entrada sem o título, com outra conta, e a de arquivo que sumiu", () => {
    const entry = [{ count: 1, file: fresh, reason: "motivo" }];
    expect(
      noticeProblems(entry, [{ file: fresh, text: "<OfflineNotice />" }])
    ).toHaveLength(1);
    expect(
      noticeProblems(entry, [{ file: fresh, text: written + written }])
    ).toHaveLength(1);
    expect(noticeProblems(entry, [])).toHaveLength(1);
  });

  it("aceita a entrada que ainda escreve o título, com motivo", () => {
    expect(
      noticeProblems(
        [{ count: 1, file: fresh, reason: "motivo" }],
        [{ file: fresh, text: written }]
      )
    ).toEqual([]);
  });

  it("reprova a entrada sem motivo", () => {
    expect(
      noticeProblems(
        [{ count: 1, file: fresh, reason: " " }],
        [{ file: fresh, text: written }]
      )
    ).toHaveLength(1);
  });

  it("reprova a lista fora de ordem ou com repetição", () => {
    const a = { file: "src/x/a.tsx", text: written };
    const b = { file: "src/x/b.tsx", text: written };
    const entryA = { count: 1, file: a.file, reason: "m" };
    const entryB = { count: 1, file: b.file, reason: "m" };
    expect(noticeProblems([entryB, entryA], [a, b])).toHaveLength(1);
    expect(noticeProblems([entryA, entryA, entryB], [a, b])).toHaveLength(1);
    expect(noticeProblems([entryA, entryB], [a, b])).toEqual([]);
  });
});

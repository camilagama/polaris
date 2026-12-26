import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * The refinements of the design system that a class string can drift from again: the faded look of a disabled
 * control, the hand-written focus ring, the error paragraph without the `Alert`, the support text typed out in
 * place of `SUPPORT_CLASS`, the wrapping link button recipe typed out outside `ui/button.tsx`, the save phrases typed out outside
 * `lib/save-text.ts` and the skeleton drawn
 * outside `ui/`. Each scan reads every `.ts` and `.tsx` of `src` as
 * text (tests and the offline lab left out). The two lists of debt are exact by file and number of uses: a use that
 * is new fails, and a file that no longer has the use must leave the list in the same change.
 */
const SRC = fileURLToPath(new URL("../src", import.meta.url));
const SOURCE_FILE = /\.tsx?$/;
const TEST_FILE = /\.(?:test|spec)\.tsx?$/;
const LAB = `offline-poc${sep}`;
const SPACES = /\s+/;

type Sources = ReadonlyMap<string, string>;

function readSources(root: string): Sources {
  const sources = new Map<string, string>();
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(path);
      } else if (SOURCE_FILE.test(entry.name) && !TEST_FILE.test(entry.name)) {
        const name = relative(root, path).split(sep).join("/");
        if (!name.startsWith(LAB)) {
          sources.set(name, readFileSync(path, "utf8"));
        }
      }
    }
  };
  walk(root);
  return sources;
}

function countBy(
  sources: Sources,
  pattern: RegExp,
  skip: (path: string) => boolean = () => false
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const [path, text] of sources) {
    const uses = skip(path) ? 0 : [...text.matchAll(pattern)].length;
    if (uses > 0) {
      counts[path] = uses;
    }
  }
  return counts;
}

const sorted = (counts: Record<string, number>) =>
  Object.fromEntries(
    Object.entries(counts).sort(([a], [b]) => (a < b ? -1 : 1))
  );

const SUPPORT_LITERAL = /text-muted-foreground text-support/g;
const WRAPPING_LINK_RECIPE =
  /h-auto min-h-ctl-sm max-w-full whitespace-normal py-1\.5 text-left/g;
const SAVE_PHRASES = /Salvando…|Salvar alterações/g;
const LOOSE_SKELETON = /<Skeleton\b/g;
const HAND_RING = /(?<![\w\]-])focus-visible:outline-3/g;
const ERROR_PARAGRAPH = /<p\b[^>]*\brole="alert"/g;
const FADE =
  /(?<![\w-])([\w:[\]()=/-]*disabled[\w:[\]()=/-]*):opacity-(\d+)(?!\d)/g;
const DISABLED_OPACITY = 50;

const fadesOff = (sources: Sources): string[] => {
  const found: string[] = [];
  for (const [path, text] of sources) {
    if (!path.startsWith("ui/")) {
      continue;
    }
    for (const [, variant = "", amount = ""] of text.matchAll(FADE)) {
      if (Number(amount) !== DISABLED_OPACITY && Number(amount) !== 100) {
        found.push(`${path}: ${variant}:opacity-${amount}`);
      }
    }
  }
  return found;
};

const SUPPORT_LITERAL_DEBT: Record<string, number> = {};

const HAND_STATUS_PARAGRAPH =
  /<p\s+className="(?:text-pretty text-muted-foreground|text-muted-foreground(?: text-pretty)?)(?: \[overflow-wrap:anywhere\])?"/g;

/**
 * The muted paragraph typed out by hand. The state phrase that is the only content of a block is `StatusLine`; what
 * stays is closed by file and number of uses.
 */
const HAND_STATUS_PARAGRAPH_ALLOWED: Record<string, number> = {
  "app-shell/not-found-page.tsx": 1,
  "catalog/product-import/import-preview-step.tsx": 1,
  "legal/legal-page.tsx": 1,
  "offline/logout-dialog.tsx": 1,
  "sales/sale-history-page.tsx": 1,
  "settings/email-preference-card.tsx": 1,
  "ui-gallery/ui-gallery.tsx": 7,
  "ui/status-line.tsx": 1,
};

// SIS-27: exceção conhecida, só diminui; migrar para a forma passada ao ListBlock mexe nas alturas reservadas e nos testes de CLS.
const LOOSE_SKELETON_DEBT: Record<string, number> = {};

/**
 * The route fallback: a skeleton that replaces a whole route while its code or its first read arrives. There are two
 * kinds. A screen's own fallback lives next to the screen it stands in for and closes in height with that screen's
 * first render. The generic `app-shell/page-loading.tsx` lives in the shell, serves a route not yet known, and has no
 * screen height to close. A new file enters only with the architecture review, with its exact count and a written
 * reason.
 */
const ROUTE_FALLBACK: readonly {
  file: string;
  loose: number;
  reason: string;
}[] = [
  {
    file: "app-shell/page-loading.tsx",
    loose: 1,
    reason:
      "o título da página é uma barra isolada de 24 px de altura e nenhuma forma de ui/ a desenha (LineSkeleton é a linha de apoio de 18 px)",
  },
  {
    file: "catalog/public-catalog-page.tsx",
    loose: 4,
    reason:
      "esqueleto da rota pública inteira: os campos (com dica e a caixa alta da descrição) passam por FieldSkeleton, as legendas por GroupLegendSkeleton, as linhas de apoio por LineSkeleton e a linha de produto por RowSkeleton e SwitchSkeleton; ficam à mão o botão de salvar, o texto do catálogo, os botões do cabeçalho de Produtos e a busca sem rótulo, que nenhuma forma de ui/ desenha",
  },
  {
    file: "expenses/expenses-loading.tsx",
    loose: 5,
    reason:
      "as caixas de Despesas (título com o botão, abas, linha de filtros e cartão da lista) têm altura fixa em rem e nenhuma forma de ui/ tem essas medidas",
  },
];

const MIN_REASON = 20;

interface SkeletonLists {
  debt: Readonly<Record<string, number>>;
  fallback: readonly { file: string; loose: number; reason: string }[];
}

function looseSkeletonFaults(
  found: Readonly<Record<string, number>>,
  { debt, fallback }: SkeletonLists
): string[] {
  const faults: string[] = [];
  const entries = new Map(fallback.map((entry) => [entry.file, entry]));
  for (const [path, uses] of Object.entries(found)) {
    const entry = entries.get(path);
    const owed = debt[path];
    if (entry && owed !== undefined) {
      faults.push(
        `${path}: está na dívida e na categoria de rota ao mesmo tempo`
      );
    } else if (entry) {
      if (uses !== entry.loose) {
        faults.push(
          `${path}: ${uses} barras soltas, a categoria de rota diz ${entry.loose}`
        );
      }
    } else if (owed === undefined) {
      faults.push(`${path}: ${uses} barras soltas fora das duas listas`);
    } else if (uses !== owed) {
      faults.push(`${path}: ${uses} barras soltas, a dívida diz ${owed}`);
    }
  }
  const seen = new Set<string>();
  fallback.forEach((entry, index) => {
    const before = fallback[index - 1];
    if (seen.has(entry.file)) {
      faults.push(`${entry.file}: repetido na categoria de rota`);
    }
    seen.add(entry.file);
    if (before && before.file.localeCompare(entry.file, "en") >= 0) {
      faults.push(
        `${entry.file}: fora da ordem alfabética da categoria de rota`
      );
    }
  });
  for (const entry of fallback) {
    if (found[entry.file] === undefined && entry.loose > 0) {
      faults.push(`${entry.file}: sem barra solta, saia da categoria de rota`);
    }
    if (entry.reason.trim().length <= MIN_REASON) {
      faults.push(`${entry.file}: a categoria de rota pede o motivo escrito`);
    }
    if (entry.loose === 0) {
      faults.push(`${entry.file}: sem barra solta, saia da categoria de rota`);
    }
  }
  for (const path of Object.keys(debt)) {
    if (found[path] === undefined) {
      faults.push(`${path}: sem barra solta, saia da dívida`);
    }
  }
  return faults;
}

const real = readSources(SRC);

describe("a disabled control fades to 50% in every piece of ui/", () => {
  it("has no other opacity in a disabled variant", () => {
    expect(fadesOff(real)).toEqual([]);
  });

  it("catches 40, 60 and 70 in the variants the pieces use, and lets 50 and the 100 that cancels a fade pass", () => {
    const plant = (classes: string) => new Map([["ui/x.tsx", classes]]);
    expect(fadesOff(plant("aria-disabled:opacity-40"))).toHaveLength(1);
    expect(fadesOff(plant("has-disabled:opacity-60"))).toHaveLength(1);
    expect(
      fadesOff(plant("data-disabled:opacity-70 disabled:opacity-50"))
    ).toHaveLength(1);
    expect(
      fadesOff(plant("disabled:opacity-50 aria-disabled:opacity-100"))
    ).toEqual([]);
  });

  it("reads only ui/", () => {
    expect(fadesOff(new Map([["home/x.tsx", "disabled:opacity-40"]]))).toEqual(
      []
    );
  });
});

describe("the focus ring", () => {
  it("is never written by hand: `focus-ring` outside, `focus-ring-inset` inside", () => {
    expect(countBy(real, HAND_RING)).toEqual({});
  });

  it("catches the hand-written outline", () => {
    const planted = new Map([
      [
        "a.tsx",
        `className="focus-visible:outline-3 focus-visible:outline-ring"`,
      ],
      ["b.tsx", `className="focus-ring-inset has-[:focus-visible]:outline-3"`],
      ["c.tsx", `className="md:focus-visible:outline-3"`],
    ]);
    expect(countBy(planted, HAND_RING)).toEqual({ "a.tsx": 1, "c.tsx": 1 });
  });
});

describe("an error that is not a field's", () => {
  it('is an `Alert` (or `ReadErrorNotice`), never a paragraph with `role="alert"`', () => {
    expect(countBy(real, ERROR_PARAGRAPH)).toEqual({});
  });

  it("catches the paragraph, on one line or on several, and lets the Alert pass", () => {
    const planted = new Map([
      ["a.tsx", `<p className="text-destructive" role="alert">x</p>`],
      ["b.tsx", `<p\n  className="x"\n  ref={r}\n  role="alert"\n>`],
      ["c.tsx", `<Alert role="alert" variant="destructive">`],
    ]);
    expect(countBy(planted, ERROR_PARAGRAPH)).toEqual({
      "a.tsx": 1,
      "b.tsx": 1,
    });
  });
});

describe("the support text", () => {
  it("has the literal only where the list below says, and only that many times", () => {
    const skipConstant = (path: string) => path === "ui/title-class.ts";
    expect(sorted(countBy(real, SUPPORT_LITERAL, skipConstant))).toEqual(
      sorted(SUPPORT_LITERAL_DEBT)
    );
  });

  it("keeps the class of the constant equal to the literal the list counts", async () => {
    const { SUPPORT_CLASS } = await import("../src/ui/title-class");
    expect(SUPPORT_CLASS.split(SPACES)).toEqual([
      "text-muted-foreground",
      "text-support",
    ]);
  });

  it("counts a use in any file, so a new one is not in the list", () => {
    const planted = new Map([
      ["a.tsx", `"text-muted-foreground text-support"`],
    ]);
    expect(countBy(planted, SUPPORT_LITERAL)).toEqual({ "a.tsx": 1 });
  });
});

describe("the state phrase that is the whole content of a block", () => {
  it("is `StatusLine`; the hand-written muted paragraph stays only where the list says, and only that many times", () => {
    expect(sorted(countBy(real, HAND_STATUS_PARAGRAPH))).toEqual(
      sorted(HAND_STATUS_PARAGRAPH_ALLOWED)
    );
  });

  it("counts a use in any file, on one line or on several, so a new one is not in the list", () => {
    const planted = new Map([
      ["a.tsx", `<p className="text-muted-foreground">Sem conexão</p>`],
      ["b.tsx", `<p\n  className="text-muted-foreground"\n  id="x"\n>`],
      ["c.tsx", "<StatusLine>Sem conexão</StatusLine>"],
      ["d.tsx", `<p className="text-muted-foreground text-support">x</p>`],
      ["e.tsx", `<p className="text-pretty text-muted-foreground">x</p>`],
      ["f.tsx", `<p className="text-muted-foreground text-pretty">x</p>`],
      [
        "g.tsx",
        `<p className="text-pretty text-muted-foreground [overflow-wrap:anywhere]">x</p>`,
      ],
    ]);
    expect(countBy(planted, HAND_STATUS_PARAGRAPH)).toEqual({
      "a.tsx": 1,
      "b.tsx": 1,
      "e.tsx": 1,
      "f.tsx": 1,
      "g.tsx": 1,
    });
  });
});

describe("the wrapping link button", () => {
  it("has its recipe written only in ui/button.tsx, as WRAPPING_LINK_CLASS", () => {
    const inButton = (path: string) => path === "ui/button.tsx";
    expect(countBy(real, WRAPPING_LINK_RECIPE, inButton)).toEqual({});
    expect(countBy(real, WRAPPING_LINK_RECIPE)).toEqual({ "ui/button.tsx": 1 });
  });

  it("catches the recipe typed out in a screen, in a string or a constant", () => {
    const inButton = (path: string) => path === "ui/button.tsx";
    const planted = new Map([
      [
        "ui/button.tsx",
        `"h-auto min-h-ctl-sm max-w-full whitespace-normal py-1.5 text-left"`,
      ],
      [
        "sales/a.tsx",
        `className="h-auto min-h-ctl-sm max-w-full whitespace-normal py-1.5 text-left"`,
      ],
      [
        "sales/b.tsx",
        `const c =\n  "h-auto min-h-ctl-sm max-w-full whitespace-normal py-1.5 text-left";`,
      ],
      ["sales/c.tsx", "className={WRAPPING_LINK_CLASS}"],
    ]);
    expect(countBy(planted, WRAPPING_LINK_RECIPE, inButton)).toEqual({
      "sales/a.tsx": 1,
      "sales/b.tsx": 1,
    });
  });
});

describe("the save phrases", () => {
  it("are written only in lib/save-text.ts, as SAVING_TEXT and SAVE_CHANGES_TEXT", () => {
    const inConstants = (path: string) => path === "lib/save-text.ts";
    expect(countBy(real, SAVE_PHRASES, inConstants)).toEqual({});
    expect(countBy(real, SAVE_PHRASES)).toEqual({ "lib/save-text.ts": 2 });
  });

  it("catches a phrase typed out in a screen or a model, and lets the constants pass", () => {
    const inConstants = (path: string) => path === "lib/save-text.ts";
    const planted = new Map([
      [
        "lib/save-text.ts",
        `export const SAVING_TEXT = "Salvando…";\nexport const SAVE_CHANGES_TEXT = "Salvar alterações";`,
      ],
      ["sales/a.tsx", `{saving ? "Salvando…" : "Cadastrar"}`],
      ["sales/b.ts", `const label = editing ? "Salvar alterações" : "Criar";`],
      ["sales/c.tsx", "{saving ? SAVING_TEXT : SAVE_CHANGES_TEXT}"],
    ]);
    expect(countBy(planted, SAVE_PHRASES, inConstants)).toEqual({
      "sales/a.tsx": 1,
      "sales/b.ts": 1,
    });
  });
});

describe("the skeleton", () => {
  it("is drawn outside ui/ only where the list below says, and only that many times", () => {
    const inPieces = (path: string) =>
      path.startsWith("ui/") || path.startsWith("ui-gallery/");
    expect(
      looseSkeletonFaults(countBy(real, LOOSE_SKELETON, inPieces), {
        debt: LOOSE_SKELETON_DEBT,
        fallback: ROUTE_FALLBACK,
      })
    ).toEqual([]);
  });

  it("keeps the route fallback list in alphabetical order, one entry per file, each file in the tree", () => {
    const files = ROUTE_FALLBACK.map((entry) => entry.file);
    expect(files).toEqual([...files].sort((a, b) => a.localeCompare(b, "en")));
    expect(new Set(files).size).toBe(files.length);
    for (const file of files) {
      expect(real.has(file), file).toBe(true);
    }
  });

  it("keeps the migrated Despesas files out of the list: a skeleton drawn loose there is counted and fails the exact list", () => {
    const migrated = [
      "expenses/expense-by-category.tsx",
      "expenses/expense-categories-panel.tsx",
      "expenses/expense-fields.tsx",
    ];
    for (const path of migrated) {
      expect(LOOSE_SKELETON_DEBT[path]).toBeUndefined();
      expect(countBy(real, LOOSE_SKELETON, () => false)[path]).toBeUndefined();
    }
    const replanted = new Map(migrated.map((path) => [path, "<Skeleton />"]));
    expect(countBy(replanted, LOOSE_SKELETON, () => false)).toEqual({
      "expenses/expense-by-category.tsx": 1,
      "expenses/expense-categories-panel.tsx": 1,
      "expenses/expense-fields.tsx": 1,
    });
  });

  it("keeps the migrated Assinatura and product-media files out of the list: a skeleton drawn loose there is counted and fails the exact list", () => {
    const migrated = [
      "catalog/product-media-panel.tsx",
      "subscription/subscription-parts.tsx",
    ];
    for (const path of migrated) {
      expect(LOOSE_SKELETON_DEBT[path]).toBeUndefined();
      expect(countBy(real, LOOSE_SKELETON, () => false)[path]).toBeUndefined();
    }
    const replanted = new Map(migrated.map((path) => [path, "<Skeleton />"]));
    expect(countBy(replanted, LOOSE_SKELETON, () => false)).toEqual({
      "catalog/product-media-panel.tsx": 1,
      "subscription/subscription-parts.tsx": 1,
    });
  });

  it("keeps the three files of the Resultado chain out of the list, and the old list fails against them", () => {
    const migrated = [
      "dashboard/parts-bar.tsx",
      "dashboard/result-chain.tsx",
      "dashboard/result-chart.tsx",
    ];
    const inPieces = (path: string) =>
      path.startsWith("ui/") || path.startsWith("ui-gallery/");
    for (const path of migrated) {
      expect(LOOSE_SKELETON_DEBT[path]).toBeUndefined();
      expect(countBy(real, LOOSE_SKELETON, inPieces)[path]).toBeUndefined();
    }
    const oldList = {
      ...LOOSE_SKELETON_DEBT,
      "dashboard/parts-bar.tsx": 2,
      "dashboard/result-chain.tsx": 2,
      "dashboard/result-chart.tsx": 1,
    };
    expect(sorted(countBy(real, LOOSE_SKELETON, inPieces))).not.toEqual(
      sorted(oldList)
    );
    const replanted = new Map(migrated.map((path) => [path, "<Skeleton />"]));
    expect(countBy(replanted, LOOSE_SKELETON, () => false)).toEqual({
      "dashboard/parts-bar.tsx": 1,
      "dashboard/result-chain.tsx": 1,
      "dashboard/result-chart.tsx": 1,
    });
  });

  it("keeps the payment profile list out of the debt, and the old list fails against it", () => {
    const path = "payment-profiles/payment-profile-list.tsx";
    const inPieces = (file: string) =>
      file.startsWith("ui/") || file.startsWith("ui-gallery/");
    expect(LOOSE_SKELETON_DEBT[path]).toBeUndefined();
    expect(countBy(real, LOOSE_SKELETON, inPieces)[path]).toBeUndefined();
    const found = countBy(real, LOOSE_SKELETON, inPieces);
    const oldDebt = { ...LOOSE_SKELETON_DEBT, [path]: 3 };
    expect(sorted(found)).not.toEqual(sorted(oldDebt));
    const replanted = new Map([[path, "<Skeleton /><Skeleton /><Skeleton />"]]);
    const loose = countBy(replanted, LOOSE_SKELETON, () => false);
    expect(loose).toEqual({ [path]: 3 });
    expect(
      looseSkeletonFaults(loose, { debt: LOOSE_SKELETON_DEBT, fallback: [] })
    ).not.toEqual([]);
  });

  describe("the route fallback list", () => {
    const lists = (
      fallback: SkeletonLists["fallback"] = ROUTE_FALLBACK,
      debt: SkeletonLists["debt"] = {}
    ): SkeletonLists => ({ debt, fallback });
    const entry = (loose: number, reason = "x".repeat(MIN_REASON + 1)) => [
      { file: "a/route.tsx", loose, reason },
    ];

    it("fails a file outside both lists", () => {
      expect(
        looseSkeletonFaults({ "sales/new.tsx": 1 }, lists(entry(1)))
      ).toContainEqual(expect.stringContaining("fora das duas listas"));
    });

    it("fails a listed file with more bars than the list says", () => {
      expect(
        looseSkeletonFaults({ "a/route.tsx": 3 }, lists(entry(2)))
      ).toContainEqual(expect.stringContaining("3 barras soltas"));
    });

    it("fails a listed file with fewer bars than the list says", () => {
      expect(
        looseSkeletonFaults({ "a/route.tsx": 1 }, lists(entry(2)))
      ).toContainEqual(expect.stringContaining("1 barras soltas"));
    });

    it("fails an entry without a written reason", () => {
      expect(
        looseSkeletonFaults({ "a/route.tsx": 1 }, lists(entry(1, "curto")))
      ).toContainEqual(expect.stringContaining("pede o motivo escrito"));
    });

    it("fails an entry that reached zero loose bars", () => {
      expect(looseSkeletonFaults({}, lists(entry(0)))).toContainEqual(
        expect.stringContaining("saia da categoria")
      );
    });

    it("fails a listed file that no longer has a loose bar, with a number above zero", () => {
      expect(looseSkeletonFaults({}, lists(entry(2)))).toContainEqual(
        expect.stringContaining("saia da categoria")
      );
    });

    it("fails a repeated file and a list out of alphabetical order", () => {
      const reason = "x".repeat(MIN_REASON + 1);
      const found = { "a/route.tsx": 1, "b/route.tsx": 1 };
      expect(
        looseSkeletonFaults(
          found,
          lists([
            { file: "a/route.tsx", loose: 1, reason },
            { file: "a/route.tsx", loose: 1, reason },
          ])
        )
      ).toContainEqual(expect.stringContaining("repetido"));
      expect(
        looseSkeletonFaults(
          found,
          lists([
            { file: "b/route.tsx", loose: 1, reason },
            { file: "a/route.tsx", loose: 1, reason },
          ])
        )
      ).toContainEqual(expect.stringContaining("fora da ordem alfabética"));
    });

    it("takes a reason of 21 characters and refuses one of 20", () => {
      const found = { "a/route.tsx": 1 };
      expect(
        looseSkeletonFaults(found, lists(entry(1, "x".repeat(MIN_REASON))))
      ).toContainEqual(expect.stringContaining("pede o motivo escrito"));
      expect(
        looseSkeletonFaults(found, lists(entry(1, "x".repeat(MIN_REASON + 1))))
      ).toEqual([]);
    });

    it("passes the exact number, and does not count ui/ or the gallery", () => {
      const planted = new Map([
        ["a/route.tsx", "<Skeleton /><Skeleton />"],
        ["ui/block.tsx", "<Skeleton />"],
        ["ui-gallery/g.tsx", "<Skeleton />"],
      ]);
      const inPieces = (path: string) =>
        path.startsWith("ui/") || path.startsWith("ui-gallery/");
      expect(
        looseSkeletonFaults(
          countBy(planted, LOOSE_SKELETON, inPieces),
          lists(entry(2))
        )
      ).toEqual([]);
    });

    it("fails a debt entry that no longer has a loose bar, and passes it while it has the exact number", () => {
      const debt = { "a/old.tsx": 2 };
      expect(looseSkeletonFaults({}, lists([], debt))).toEqual([
        "a/old.tsx: sem barra solta, saia da dívida",
      ]);
      expect(looseSkeletonFaults({ "a/old.tsx": 2 }, lists([], debt))).toEqual(
        []
      );
    });

    it("fails a file that is in the debt and in the list", () => {
      expect(
        looseSkeletonFaults(
          { "a/route.tsx": 1 },
          lists(entry(1), { "a/route.tsx": 1 })
        )
      ).toContainEqual(expect.stringContaining("ao mesmo tempo"));
    });
  });

  it("skips ui/ and the gallery, and counts a screen", () => {
    const planted = new Map([
      ["ui/loading-block.tsx", "<Skeleton />"],
      ["ui-gallery/g.tsx", "<Skeleton />"],
      ["sales/new.tsx", "<Skeleton /><Skeleton />"],
    ]);
    const inPieces = (path: string) =>
      path.startsWith("ui/") || path.startsWith("ui-gallery/");
    expect(countBy(planted, LOOSE_SKELETON, inPieces)).toEqual({
      "sales/new.tsx": 2,
    });
  });
});

describe("the scan itself", () => {
  it("reads the real tree (not an empty one) and leaves tests and the lab out", () => {
    expect(real.size).toBeGreaterThan(300);
    expect([...real.keys()].some((path) => TEST_FILE.test(path))).toBe(false);
    expect(
      [...real.keys()].some((path) => path.startsWith("offline-poc/"))
    ).toBe(false);
    const empty = mkdtempSync(join(process.env.TMPDIR ?? "/tmp", "refine-"));
    try {
      expect(readSources(empty).size).toBe(0);
    } finally {
      rmSync(empty, { recursive: true });
    }
  });
});

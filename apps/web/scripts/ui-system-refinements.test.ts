import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * The refinements of the design system that a class string can drift from again: the faded look of a disabled
 * control, the hand-written focus ring, the error paragraph without the `Alert`, the support text typed out in
 * place of `SUPPORT_CLASS` and the skeleton drawn outside `ui/`. Each scan reads every `.ts` and `.tsx` of `src` as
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

const SUPPORT_LITERAL_DEBT: Record<string, number> = {
  "app-shell/not-found-page.tsx": 1,
  "app-shell/screen-title.tsx": 1,
  "app-shell/state-panel.tsx": 1,
  "catalog/product-dialog.tsx": 1,
  "catalog/product-form.tsx": 2,
  "catalog/product-import/import-file-step.tsx": 4,
  "catalog/product-import/import-preview-step.tsx": 4,
  "catalog/product-import/import-result-step.tsx": 1,
  "catalog/product-import/import-rows-table.tsx": 1,
  "catalog/product-import/import-run-step.tsx": 4,
  "catalog/product-media-file-picker.tsx": 1,
  "catalog/product-media-panel.tsx": 2,
  "catalog/product-variant-parts.tsx": 2,
  "catalog/product-variants-panel.tsx": 2,
  "catalog/products-page-parts.tsx": 1,
  "customers/customer-form.tsx": 4,
  "dashboard/dashboard-page.tsx": 1,
  "dashboard/goal-card.tsx": 4,
  "dashboard/goal-history.tsx": 1,
  "dashboard/goals-panel.tsx": 1,
  "dashboard/parts-bar.tsx": 2,
  "dashboard/quality-banner.tsx": 1,
  "dashboard/result-chain.tsx": 1,
  "dashboard/result-chart.tsx": 7,
  "data-export/data-export-list.tsx": 1,
  "expenses/expense-fields.tsx": 1,
  "expenses/expense-rules-panel.tsx": 2,
  "home/closed-store-line.tsx": 1,
  "home/goal-carousel.tsx": 1,
  "home/home-attention.tsx": 2,
  "home/home-chart.tsx": 3,
  "home/home-page.tsx": 3,
  "home/home-period-row.tsx": 1,
  "inventory/inventory-page.tsx": 1,
  "inventory/stock-action-strip.tsx": 1,
  "legal/acceptance/acceptance-page.tsx": 1,
  "legal/legal-page.tsx": 1,
  "sales/confirmed-sale-parts.tsx": 3,
  "sales/customer-summary.tsx": 2,
  "sales/offline-sale-panels.tsx": 3,
  "sales/sale-confirmed-panel.tsx": 3,
  "sales/sale-customer-panel.tsx": 2,
  "sales/sale-detail-page.tsx": 1,
  "sales/sale-draft-bar.tsx": 2,
  "sales/sale-fields.tsx": 2,
  "sales/sale-history-list.tsx": 1,
  "sales/sale-item-editor.tsx": 2,
  "sales/sale-payment-section.tsx": 10,
  "sales/sale-receipt.tsx": 4,
  "sales/sale-variant-picker.tsx": 1,
  "settings/app-version-line.tsx": 1,
  "settings/settings-screen.tsx": 1,
  "sign-in/change-password-page.tsx": 2,
  "sign-in/entry-ui.tsx": 4,
  "sign-in/new-password-field.tsx": 1,
  "sign-in/sign-in-page.tsx": 1,
  "subscription/limit-help.tsx": 3,
  "subscription/subscription-commands.tsx": 1,
  "subscription/subscription-offer.tsx": 3,
  "subscription/subscription-parts.tsx": 5,
  "ui-gallery/chart-states.tsx": 1,
  "ui/alert.tsx": 1,
  "ui/calendar-on-demand.tsx": 1,
  "ui/calendar.tsx": 1,
  "ui/card.tsx": 1,
  "ui/charts/chart-data-table.tsx": 1,
  "ui/charts/chart-text.tsx": 1,
  "ui/combobox.tsx": 2,
  "ui/date-range-picker.tsx": 1,
  "ui/empty.tsx": 1,
  "ui/field.tsx": 1,
  "ui/kpi-card.tsx": 1,
  "ui/labeled-value.tsx": 1,
  "ui/list-block.tsx": 2,
  "ui/search-field.tsx": 1,
  "ui/table.tsx": 1,
};

// SIS-27: exceção conhecida, só diminui; migrar para a forma passada ao ListBlock mexe nas alturas reservadas e nos testes de CLS.
const LOOSE_SKELETON_DEBT: Record<string, number> = {
  "app-shell/page-loading.tsx": 4,
  "catalog/product-media-panel.tsx": 1,
  "catalog/product-variants-panel.tsx": 4,
  "catalog/public-catalog-page.tsx": 11,
  "dashboard/dashboard-page.tsx": 1,
  "dashboard/goal-history.tsx": 1,
  "dashboard/parts-bar.tsx": 2,
  "dashboard/result-chain.tsx": 2,
  "dashboard/result-chart.tsx": 1,
  "data-export/data-export-list.tsx": 1,
  "expenses/expense-by-category.tsx": 2,
  "expenses/expense-categories-panel.tsx": 2,
  "expenses/expense-fields.tsx": 1,
  "expenses/expense-list.tsx": 3,
  "expenses/expenses-loading.tsx": 5,
  "home/home-chart.tsx": 2, // esqueleto escrito antes do SIS-27; migrar para a forma do ListBlock fica em tarefa própria
  "home/home-figures.tsx": 4, // idem
  "home/home-goal.tsx": 2,
  "home/home-parts.tsx": 4,
  "home/home-rhythm.tsx": 1,
  "inventory/inventory-page.tsx": 2,
  "payment-profiles/payment-profile-list.tsx": 3,
  "sales/sale-history-list.tsx": 2,
  "settings/email-preference-card.tsx": 1,
  "subscription/subscription-parts.tsx": 5,
};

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

describe("the skeleton", () => {
  it("is drawn outside ui/ only where the list below says, and only that many times", () => {
    const inPieces = (path: string) =>
      path.startsWith("ui/") || path.startsWith("ui-gallery/");
    expect(sorted(countBy(real, LOOSE_SKELETON, inPieces))).toEqual(
      sorted(LOOSE_SKELETON_DEBT)
    );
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

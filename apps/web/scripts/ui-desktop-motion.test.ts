import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const web = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path: string) => readFileSync(join(web, path), "utf8");
const THEME = "../../packages/ui/src/theme.css";

const POPUPS = [
  ["src/ui/select.tsx", "select-content"],
  ["src/ui/dropdown-menu.tsx", "dropdown-menu-content"],
  ["src/ui/popover.tsx", "popover-content"],
  ["src/ui/tooltip.tsx", "tooltip-content"],
  ["src/ui/combobox.tsx", "combobox-content"],
] as const;
const FADE_ONLY_SLOTS = [
  "dialog-overlay",
  "dialog-content",
  ...POPUPS.map(([, slot]) => slot),
];
const CURVE_OF_THE_THEME = [
  "src/ui/sidebar.tsx",
  "src/ui/progress-ring.tsx",
  "src/expenses/expense-by-category.tsx",
];

const WHITESPACE = /\s+/g;
const SLOT = /data-slot="([^"]+)"/g;
const SLOT_IN_LIST = /\[data-slot="([^"]+)"\]/g;
const WEAK_CURVE = /\bease-(?:linear|in-out|out)\b/;
const COLLAPSIBLE_WEAK_CURVE =
  /--animate-collapsible-(?:down|up):[^;]*ease-out/;
const LITERAL_DURATION = /duration-(?:\d|\[)/;
const SCALE_OR_SLIDE = /transform|scale|translate/;
const ZOOM_OR_SLIDE = /(?:zoom|slide)-(?:in|out)/;
const UNDER_FULL = /^motion-full:/;
const TOKEN_SEPARATOR = /["\s]+/;
const FADE_ONLY_BLOCK =
  /:is\(([^)]*)\):not\(\[data-align-trigger="true"\]\)\[data-(open|closed)\]/g;

const slotsOf = (file: string) =>
  [...read(file).matchAll(SLOT)].map((match) => match[1]);

describe("movimento do computador: durações e curva do tema", () => {
  const theme = read(THEME);

  it("o tema escreve as três durações e a curva uma vez", () => {
    expect(theme).toContain("--duration-quick: 140ms;");
    expect(theme).toContain("--duration-pop: 150ms;");
    expect(theme).toContain("--duration-panel: 220ms;");
    expect(theme).toContain("--ease-soft: cubic-bezier(0.23, 1, 0.32, 1);");
    expect(theme).toContain(
      "--default-transition-duration: var(--duration-quick);"
    );
    expect(theme.replace(WHITESPACE, " ")).toContain(
      "--animate-collapsible-down: collapsible-down var(--duration-panel) var(--ease-soft);"
    );
    expect(theme).not.toMatch(COLLAPSIBLE_WEAK_CURVE);
  });

  it.each(POPUPS)(
    "%s tira o movimento do popup de POPUP_MOTION, sem duração nem curva própria",
    (file) => {
      const source = read(file);
      expect(source).toContain("POPUP_MOTION");
      expect(source).not.toMatch(LITERAL_DURATION);
      expect(source).not.toMatch(WEAK_CURVE);
    }
  );

  it("o diálogo pequeno entra com escala 0,97 e sai em 140 ms; o de formulário não escala", () => {
    const source = read("src/ui/dialog.tsx");
    expect(source).toContain(
      '!isForm && "motion-full:data-open:zoom-in-[0.97]"'
    );
    expect(
      source.match(/motion-full:data-closed:duration-\(--duration-quick\)/g)
    ).toHaveLength(2);
    expect(
      source.match(/motion-full:duration-\(--duration-panel\)/g)
    ).toHaveLength(2);
    expect(source).not.toMatch(LITERAL_DURATION);
  });

  it.each(CURVE_OF_THE_THEME)(
    "%s usa a curva e as durações do tema, sem linear nem ease-out",
    (file) => {
      const source = read(file);
      expect(source).toContain("ease-(--ease-soft)");
      expect(source).not.toMatch(WEAK_CURVE);
      expect(source).not.toMatch(LITERAL_DURATION);
    }
  );

  it("o polegar do Switch desliza em 140 ms só no nível full", () => {
    expect(read("src/ui/switch.tsx")).toContain(
      "motion-full:transition-[translate] motion-full:duration-(--duration-quick)"
    );
  });

  it("o aviso entra pelo lado por onde sai: da direita no computador, de cima abaixo de 760 px", () => {
    const source = read("src/ui/toast.tsx");
    expect(source).toContain("md:data-[starting-style]:translate-x-6");
    expect(source).toContain("max-md:data-[starting-style]:-translate-y-6");
    expect(source).toContain(
      "data-[ending-style]:data-[swipe-direction=right]:translate-x-6"
    );
    expect(source).toContain(
      "data-[ending-style]:data-[swipe-direction=up]:-translate-y-6"
    );
  });

  it("a faixa de filtro desliza a pílula só no nível full; a aba de tela não", () => {
    const source = read("src/ui/tabs.tsx");
    expect(source).toContain('variant === "segmented"');
    expect(source).toContain("motion-full:data-active:bg-transparent!");
    const pill = read("src/ui/tabs-pill.ts");
    expect(pill).toContain("motion-full:block");
    expect(pill).toContain("motion-full:transition-[translate,width]");
    expect(pill).toContain("hidden");
  });

  it("a tela que chega depois do esqueleto aparece com o rise, só no nível full", () => {
    for (const file of [
      "src/app-shell/app.tsx",
      "src/app-shell/screen-tabs.tsx",
    ]) {
      expect(read(file), file).toContain(
        "motion-full:animate-rise motion-full:fill-mode-backwards"
      );
    }
  });
});

describe("movimento reduzido: só opacidade no diálogo e nos popups", () => {
  const theme = read(THEME);
  const reduce = theme.slice(
    theme.indexOf("@media (prefers-reduced-motion: reduce)")
  );

  it("a lista de exceção é exatamente a dos data-slot do diálogo e dos popups, na abertura e no fechamento", () => {
    const seen = new Map<string, (string | undefined)[]>();
    for (const match of reduce.matchAll(FADE_ONLY_BLOCK)) {
      seen.set(
        match[2] ?? "",
        [...(match[1] ?? "").matchAll(SLOT_IN_LIST)].map((one) => one[1])
      );
    }
    expect([...seen.keys()].sort()).toEqual(["closed", "open"]);
    for (const slots of seen.values()) {
      expect(slots).toEqual(FADE_ONLY_SLOTS);
    }
  });

  it("cada slot da lista existe no componente que o desenha", () => {
    for (const [file, slot] of POPUPS) {
      expect(slotsOf(file)).toContain(slot);
    }
    expect(slotsOf("src/ui/dialog.tsx")).toEqual(
      expect.arrayContaining(["dialog-overlay", "dialog-content"])
    );
  });

  it("a exceção é um fade de 140 ms na curva do tema, sem escala nem deslize", () => {
    expect(reduce).toContain(
      "animation: popup-fade-in var(--duration-quick) var(--ease-soft) both"
    );
    expect(reduce).toContain(
      "animation: popup-fade-out var(--duration-quick) var(--ease-soft) both"
    );
    const keyframes = theme.slice(theme.indexOf("@keyframes popup-fade-in"));
    expect(keyframes).not.toMatch(SCALE_OR_SLIDE);
  });

  it("o zoom e o deslize do popup ficam sob motion-full:, para o fade ser a única coisa que sobra", () => {
    const tokens = read("src/ui/popup-motion.ts").split(TOKEN_SEPARATOR);
    const moving = tokens.filter((token) => ZOOM_OR_SLIDE.test(token));
    expect(moving.length).toBeGreaterThan(0);
    for (const token of moving) {
      expect(token).toMatch(UNDER_FULL);
    }
  });
});

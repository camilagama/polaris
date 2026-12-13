/** The h1 of a screen: one wrap rule for every title, so a long word breaks with a hyphen (`lang` of the page is pt-BR) before it breaks by letter. Kept in `ui/` so the gallery, which cannot import a screen, writes the same title. */
export const H1_CLASS =
  "min-w-0 text-title [overflow-wrap:anywhere] hyphens-auto";

/** The h2 of a screen drawn as a tab: same wrap rule as the title. */
export const H2_CLASS =
  "min-w-0 text-section [overflow-wrap:anywhere] hyphens-auto";

/** The supporting text under a title or a field: muted ink at the support size. One constant, so a change of color or size is one edit and not one per screen. */
export const SUPPORT_CLASS = "text-muted-foreground text-support";

/** The name a person typed, on one line: it breaks anywhere so a long name never widens the row. */
export const NAME_CLASS = "font-medium [overflow-wrap:anywhere]";

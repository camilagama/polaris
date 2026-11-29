/**
 * Where an element of JSX ends for the source scans that read one element's classes: at the next `;` or `<`, or at the
 * first `>` that is not part of a Tailwind variant (`[&>svg]:`, `has-[>svg]:`, `[&:has(>svg)]:`) or of an arrow `=>`.
 * Stopping at the first `>` would cut the read short at a variant and let a class after it go unchecked.
 */
export const ELEMENT_BOUNDARY =
  /[;<]|(?<!=|(?:^|[\s"'`])[\w!:-]*\[[^\s"'`;<]*)>/;

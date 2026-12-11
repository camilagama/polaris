const NAME_WORDS = /\s+/u;

/** The first letter of the first and of the last word of a person's name ("Ana Lima" → "AL"); one word gives one letter and a blank name gives "". */
export function personInitials(name: string): string {
  const words = name.trim().split(NAME_WORDS);
  const edges = words.length > 1 ? [words[0], words.at(-1)] : [words[0]];
  return edges
    .map((word) => Array.from(word ?? "")[0] ?? "")
    .join("")
    .toLocaleUpperCase("pt-BR");
}

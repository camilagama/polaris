export function foldText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

const WHITESPACE = /\s+/;

/** The words of a typed search, split as the server splits them (`searchWords` in packages/db). */
export function searchWords(text: string): string[] {
  return text.trim().split(WHITESPACE).filter(Boolean);
}

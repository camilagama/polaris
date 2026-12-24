import { type SQL, type SQLWrapper, sql } from "drizzle-orm";

const likeSpecialCharactersPattern = /[\\%_]/g;
const whitespacePattern = /\s+/;

// texto do lojista vira busca literal no LIKE: \, % e _ escapados
export function likePattern(text: string): string {
  return `%${text.replace(likeSpecialCharactersPattern, "\\$&")}%`;
}

/** Each distinct word of a typed search; the contract caps the text at 100 characters, so at most 50 words. */
export function searchWords(text: string): string[] {
  return [...new Set(text.trim().split(whitespacePattern))].filter(Boolean);
}

/**
 * The same folding as the device (`foldText` in apps/web/src/lib/fold-text.ts): decomposed, without diacritics, in
 * lower case. The class is `\p{Diacritic}` up to U+036F, which PostgreSQL's regular expressions do not name; marks of
 * other scripts stay on both sides, so an exact search still finds them.
 */
export function foldedText(text: SQLWrapper): SQL {
  return sql`lower(regexp_replace(normalize(${text}, NFD), '[\`\\^\\u00A8\\u00AF\\u00B4\\u00B7\\u00B8\\u02B0-\\u034E\\u0350-\\u0357\\u035D-\\u0362]', '', 'g'))`;
}

/** `text` has every one of the pieces, in any order, whatever the accents and the case. The text is folded once. */
export function containsEveryPiece(
  text: SQLWrapper,
  pieces: readonly string[]
): SQL {
  const patterns = pieces.map((piece) =>
    foldedText(sql`${likePattern(piece)}::text`)
  );
  return sql`${foldedText(text)} LIKE ALL (ARRAY[${sql.join(patterns, sql`, `)}]::text[])`;
}

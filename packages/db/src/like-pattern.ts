const likeSpecialCharactersPattern = /[\\%_]/g;

// texto do lojista vira busca literal no ILIKE: \, % e _ escapados
export function likePattern(text: string): string {
  return `%${text.replace(likeSpecialCharactersPattern, "\\$&")}%`;
}

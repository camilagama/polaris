const TRAILING_SLASHES = /\/+$/;

// "/" vira "" de propósito: os chamadores só comparam o fim do caminho com endsWith.
export function withoutTrailingSlashes(pathname: string): string {
  return pathname.replace(TRAILING_SLASHES, "");
}

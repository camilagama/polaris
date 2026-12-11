const trailingSlashes = /\/+$/;

// "/" vira "" de propósito: os chamadores só comparam o fim do caminho com endsWith.
export function withoutTrailingSlashes(pathname: string): string {
  return pathname.replace(trailingSlashes, "");
}

export function normalizePathname(pathname: string): string {
  return withoutTrailingSlashes(pathname) || "/";
}

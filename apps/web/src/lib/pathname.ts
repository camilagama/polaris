const trailingSlashes = /\/+$/;

// "/" vira "" de propósito; quem precisa de "/" usa normalizePathname.
export function withoutTrailingSlashes(pathname: string): string {
  return pathname.replace(trailingSlashes, "");
}

export function normalizePathname(pathname: string): string {
  return withoutTrailingSlashes(pathname) || "/";
}

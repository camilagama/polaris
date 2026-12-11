/** The rows of an `execute` answer, whether the driver gives the array itself or `{ rows }`; no rows is `[]`. */
export function rowsOf<T>(result: unknown): T[] {
  const candidate = result as { rows?: T[] } | T[];
  return Array.isArray(candidate) ? candidate : (candidate.rows ?? []);
}

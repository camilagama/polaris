export interface NewestRead {
  promise: Promise<boolean>;
  token: number;
}

/**
 * A read that ended while the screen is gone (or when no newer read took over,
 * e.g. a saved command also invalidates reads) ends quietly with `true`; a read
 * overtaken by a newer one answers with the newer one's result.
 */
export function overtakenResult(
  newest: NewestRead | null,
  token: number,
  mounted: boolean
): Promise<boolean> | boolean {
  return mounted && newest !== null && newest.token !== token
    ? newest.promise
    : true;
}

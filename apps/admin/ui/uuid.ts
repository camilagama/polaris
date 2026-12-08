const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** True for a UUID: the only thing of the server's that a path of the Admin or a retry's URL carries (AC-C6). */
export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

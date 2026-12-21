export function describedByIds(
  ...ids: (string | false | null | undefined)[]
): string | undefined {
  const list = ids.filter(Boolean).join(" ");
  return list.length > 0 ? list : undefined;
}

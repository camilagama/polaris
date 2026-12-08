export function isOneOf<T extends string>(
  values: readonly T[],
  value: string
): value is T {
  // O cast alarga a lista só para a comparação: includes() exige o tipo do argumento.
  return (values as readonly string[]).includes(value);
}

/**
 * The "Opcional" seal beside a field's label, in the same words on every form (DESIGN.md). It carries no `sr-only` and
 * no `aria-hidden`: the reader says it as part of the label ("Motivo Opcional"), and the e2e find the field by that
 * name. The space before it stays with the caller, as in `{label}{" "}<OptionalMark />`.
 */
export function OptionalMark() {
  return <span className="font-normal text-muted-foreground">Opcional</span>;
}

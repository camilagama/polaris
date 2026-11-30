const NEW_TAB_HINT = "abre em outra aba";

/** Screen-reader only: a link that opens another tab says so, so the person does not lose their place. */
export function NewTabHint() {
  return <span className="visually-hidden"> ({NEW_TAB_HINT})</span>;
}

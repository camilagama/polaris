/** How the save of a form tells two values of each field apart: the same function says "touched" and "changed". */
export type SameFields<Draft extends object> = {
  readonly [Field in keyof Draft]-?: (
    one: Draft[Field],
    other: Draft[Field]
  ) => boolean;
};

/** Text as most saves compare it: spaces at the ends do not count. */
export function sameTrimmed(one: string, other: string): boolean {
  return one.trim() === other.trim();
}

function fieldsOf<Draft extends object>(
  same: SameFields<Draft>
): (keyof Draft)[] {
  return Object.keys(same) as (keyof Draft)[];
}

export function isSameDraft<Draft extends object>(
  same: SameFields<Draft>,
  one: Draft,
  other: Draft
): boolean {
  return fieldsOf(same).every((field) => same[field](one[field], other[field]));
}

/**
 * The form once newer data arrive: a field nobody touched since the form opened takes the value read now, a touched one
 * stays as typed. A value that did not move keeps its own writing, so the text under the cursor is not rewritten.
 * The caller changes the version it sends in the same step, and `reread` becomes the `opened` of the next time.
 */
export function joinReread<Draft extends object>(
  same: SameFields<Draft>,
  { opened, reread, typed }: { opened: Draft; reread: Draft; typed: Draft }
): Draft {
  const joined = { ...typed };
  for (const field of fieldsOf(same)) {
    if (
      same[field](typed[field], opened[field]) &&
      !same[field](typed[field], reread[field])
    ) {
      joined[field] = reread[field];
    }
  }
  return joined;
}

/**
 * Each contact is an atom: as wide as the line allows (never wider), and only a contact wider than the whole line
 * breaks, at any character (an e-mail wider than the line breaks before the "@" first, see `EmailText`, and anywhere
 * only if a part still does not fit).
 */
export const CONTACT_CLASS = "inline-block max-w-full [overflow-wrap:anywhere]";

/**
 * A break opportunity before the "@" makes a too-wide address break between user and domain; `overflow-wrap:anywhere`
 * stays as the net for a part that is longer than the line. The `<wbr>` adds no character, so the text, the accessible
 * name and what is copied stay the exact address.
 */
export function EmailText({ email }: { email: string }) {
  const at = email.indexOf("@");
  if (at <= 0) {
    return email;
  }
  return (
    <>
      {email.slice(0, at)}
      <wbr />
      {email.slice(at)}
    </>
  );
}

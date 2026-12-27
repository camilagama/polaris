// the bidirectional controls would let a name turn the text around it; nothing a store's name needs
const BIDI_CONTROLS = /[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;

export function withoutBidiControls(name: string): string {
  return name.replaceAll(BIDI_CONTROLS, "");
}

/**
 * The store's name for an e-mail that must go out whatever the name is: without the bidirectional controls, or as it
 * came when that would leave it blank.
 */
export function emailStoreName(name: string): string {
  const clean = withoutBidiControls(name);
  return clean.trim() ? clean : name;
}

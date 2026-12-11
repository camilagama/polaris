/** Lowercase hex of bytes, two characters per byte (a byte under 0x10 keeps its leading zero). */
export function hexOf(bytes: Uint8Array): string {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

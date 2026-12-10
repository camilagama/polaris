export function trimmedCodePoints(text: string): number {
  return [...text.trim()].length;
}

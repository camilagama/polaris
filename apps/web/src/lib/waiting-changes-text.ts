import { pluralWord, quantityText } from "./count-text";

/**
 * What a screen says over figures that leave out the changes still kept on this device, or null with none. `where`
 * names the figures as that screen calls them.
 */
export function waitingChangesText(
  waitingChanges: number,
  where: "no resultado" | "nestes números"
): string | null {
  return waitingChanges > 0
    ? `Há ${quantityText(waitingChanges, "alteração guardada", "alterações guardadas")} neste aparelho que ainda não ${pluralWord(waitingChanges, "entra", "entram")} ${where}.`
    : null;
}

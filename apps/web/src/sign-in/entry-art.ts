import {
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

/**
 * The picture of the right half of the entry pages (ADR 0108; DESIGN.md S-50): one picture per visit, the one of the
 * day in the order of the Admin, asked for only from 1024 px and only after the form is on the screen. Until it is
 * decoded the panel stays empty; an empty list, any failure, 3 s without a decoded picture, no connection or the
 * browser asking to save data bring the drawing instead (`reserve`), silently: an expected outcome, never a notice
 * nor a report. What was decided stays for the rest of the visit, so the drawing is never followed by a picture.
 */

export const ENTRY_ART_LIST_PATH = "/api/public/entry-art";
/** The width from which the page has two halves (`lg:`); under it nothing is asked for. */
export const ENTRY_ART_MIN_WIDTH = 1024;
export const ENTRY_ART_DEADLINE_MS = 3000;
const IDLE_TIMEOUT_MS = 1000;
const DAY_MS = 86_400_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const FOCUS_VALUES = ["center", "top", "bottom", "left", "right"] as const;

export type EntryArtFocus = (typeof FOCUS_VALUES)[number];

interface PictureSize {
  height: number;
  width: number;
}

export interface EntryArtPicture {
  focus: EntryArtFocus;
  id: string;
  large: PictureSize;
  small: PictureSize;
}

export type EntryArtState =
  | { kind: "loading"; picture: EntryArtPicture }
  | { kind: "reserve" }
  | { kind: "shown"; picture: EntryArtPicture }
  | { kind: "waiting" };

const RESERVE: EntryArtState = { kind: "reserve" };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function sizeOf(value: unknown): PictureSize | null {
  if (!isRecord(value)) {
    return null;
  }
  const { height, width } = value;
  return Number.isInteger(height) &&
    Number.isInteger(width) &&
    (height as number) > 0 &&
    (width as number) > 0
    ? { height: height as number, width: width as number }
    : null;
}

function pictureOf(value: unknown): EntryArtPicture | null {
  if (
    !(
      isRecord(value) &&
      typeof value.id === "string" &&
      UUID.test(value.id) &&
      FOCUS_VALUES.includes(value.focus as EntryArtFocus)
    )
  ) {
    return null;
  }
  const large = sizeOf(value.large);
  const small = sizeOf(value.small);
  return large && small
    ? { focus: value.focus as EntryArtFocus, id: value.id, large, small }
    : null;
}

/** The pictures of the answer of the list; anything unexpected in it is no picture at all. */
export function parseEntryArtList(value: unknown): EntryArtPicture[] {
  if (!(isRecord(value) && Array.isArray(value.images))) {
    return [];
  }
  const pictures = value.images.map(pictureOf);
  return pictures.every((picture) => picture !== null)
    ? (pictures as EntryArtPicture[])
    : [];
}

/** The day of the year on this device, from 0 (the 1st of January). */
export function dayOfYear(date: Date): number {
  const today = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  return Math.round((today - Date.UTC(date.getFullYear(), 0, 1)) / DAY_MS);
}

/** The picture of the day: `day of the year mod N`, in the order of the Admin. */
export function pictureOfTheDay(
  pictures: readonly EntryArtPicture[],
  date: Date
): EntryArtPicture | null {
  if (pictures.length === 0) {
    return null;
  }
  return pictures[dayOfYear(date) % pictures.length] ?? null;
}

/** The two files of a picture for `srcset`: the browser takes one, by the width of half the window. */
export function pictureSources(picture: EntryArtPicture) {
  const base = `${ENTRY_ART_LIST_PATH}/${picture.id}`;
  return {
    sizes: "50vw",
    src: `${base}/large`,
    srcSet: `${base}/small ${picture.small.width}w, ${base}/large ${picture.large.width}w`,
  };
}

/** Runs `task` when the browser is idle (or soon, where there is no `requestIdleCallback`: Safari); returns the cancel. */
function whenIdle(task: () => void): () => void {
  if (typeof window.requestIdleCallback === "function") {
    const handle = window.requestIdleCallback(task, {
      timeout: IDLE_TIMEOUT_MS,
    });
    return () => window.cancelIdleCallback(handle);
  }
  const handle = window.setTimeout(task, 1);
  return () => window.clearTimeout(handle);
}

function savingData(): boolean {
  const { connection } = navigator as Navigator & {
    connection?: { saveData?: boolean };
  };
  return connection?.saveData === true;
}

/** What the visit already decided, for the next entry page of the same visit (`/entrar` → `/esqueci-a-senha`). */
let visit: EntryArtState | undefined;

/** Tests start each visit anew. */
export function forgetEntryArtVisit(): void {
  visit = undefined;
}

function isFinal(state: EntryArtState): boolean {
  return state.kind === "reserve" || state.kind === "shown";
}

async function fetchPicture(
  signal: AbortSignal
): Promise<EntryArtPicture | null> {
  const response = await fetch(ENTRY_ART_LIST_PATH, {
    credentials: "omit",
    signal,
  });
  if (!response.ok) {
    return null;
  }
  return pictureOfTheDay(parseEntryArtList(await response.json()), new Date());
}

/**
 * The state of the panel. `wide` is read once, at the first render: a page opened under 1024 px shows the drawing for
 * the whole visit (it is hidden there anyway) and widening the window later asks for nothing.
 */
export function useEntryArt(wide: boolean): {
  imageRef: RefObject<HTMLImageElement | null>;
  state: EntryArtState;
} {
  const [state, setState] = useState<EntryArtState>(() => {
    visit ??= wide ? { kind: "waiting" } : RESERVE;
    return visit.kind === "shown"
      ? { kind: "loading", picture: visit.picture }
      : visit;
  });
  const imageRef = useRef<HTMLImageElement | null>(null);
  const settled = useRef(isFinal(state));

  const decide = useCallback((next: EntryArtState) => {
    if (settled.current) {
      return;
    }
    if (isFinal(next)) {
      settled.current = true;
      visit = next;
    }
    setState(next);
  }, []);
  const failed = useCallback(() => decide(RESERVE), [decide]);

  const final = isFinal(state);
  useEffect(() => {
    if (final) {
      return;
    }
    const timer = window.setTimeout(failed, ENTRY_ART_DEADLINE_MS);
    return () => window.clearTimeout(timer);
  }, [failed, final]);

  useEffect(() => {
    if (state.kind !== "waiting") {
      return;
    }
    if (navigator.onLine === false || savingData()) {
      failed();
      return;
    }
    const controller = new AbortController();
    const cancel = whenIdle(() => {
      fetchPicture(controller.signal)
        .then((picture) =>
          decide(picture ? { kind: "loading", picture } : RESERVE)
        )
        .catch(() => {
          if (!controller.signal.aborted) {
            failed();
          }
        });
    });
    return () => {
      cancel();
      controller.abort();
    };
  }, [decide, failed, state.kind]);

  const loading = state.kind === "loading" ? state.picture : null;
  useEffect(() => {
    const image = imageRef.current;
    if (loading === null || image === null) {
      return;
    }
    let current = true;
    image.decode().then(
      () => current && decide({ kind: "shown", picture: loading }),
      () => current && failed()
    );
    return () => {
      current = false;
    };
  }, [decide, failed, loading]);

  return { imageRef, state };
}

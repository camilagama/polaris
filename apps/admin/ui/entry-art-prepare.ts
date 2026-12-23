/**
 * A picture of the entry screen made ready in the operator's browser (ADR 0108): the 4:5 box of the chosen framing,
 * a large JPEG of 1200 to 1600 px of width, never enlarged, and a small one of exactly 800 x 1000. The original never
 * leaves the browser. The server rebuilds both files and takes their sizes from them, so nothing here is trusted.
 */

export type EntryArtFocus = "bottom" | "center" | "left" | "right" | "top";

export type PrepareProblem = "failed" | "format" | "too_big" | "too_small";

export interface PreparedFiles {
  large: Blob;
  small: Blob;
}

export type Prepared =
  | { files: PreparedFiles; ok: true }
  | { ok: false; problem: PrepareProblem };

/** The largest original the operator may choose. */
export const MAX_INPUT_BYTES = 10 * 1024 * 1024;
/** The server's ceiling for each prepared file. */
const MAX_FILE_BYTES = 1024 * 1024;
const TYPES: ReadonlySet<string> = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);
const MIN_WIDTH = 1200;
const MIN_HEIGHT = 1500;
const LARGE_WIDTHS = [1600, 1400, MIN_WIDTH] as const;
const SMALL_WIDTH = 800;
const QUALITY = 0.85;
/** Tried at the narrowest width alone, when 0.85 is still over the ceiling. */
const LOWER_QUALITIES = [0.75, 0.65] as const;
/** Where the box sits in what is left of each axis: the `object-position` of the same word on the entry screen. */
const SHARE: Readonly<Record<EntryArtFocus, readonly [x: number, y: number]>> =
  {
    bottom: [0.5, 1],
    center: [0.5, 0.5],
    left: [0, 0.5],
    right: [1, 0.5],
    top: [0.5, 0],
  };

interface Box {
  height: number;
  width: number;
  x: number;
  y: number;
}

/** The largest 4:5 box inside a picture, placed by its framing. */
export function cropBox(
  { height, width }: { height: number; width: number },
  focus: EntryArtFocus
): Box {
  const wide = width * 5 > height * 4;
  const boxWidth = wide ? Math.floor((height * 4) / 5) : width;
  const boxHeight = wide ? height : Math.floor((width * 5) / 4);
  const [shareX, shareY] = SHARE[focus];
  return {
    height: boxHeight,
    width: boxWidth,
    x: Math.round((width - boxWidth) * shareX),
    y: Math.round((height - boxHeight) * shareY),
  };
}

interface Attempt {
  quality: number;
  width: number;
}

/** The large file narrows first, keeping the quality; only the narrowest one gives up quality. */
function attemptsOf(widths: readonly number[]): Attempt[] {
  const narrowest = Math.min(...widths);
  return [
    ...widths.map((width) => ({ quality: QUALITY, width })),
    ...LOWER_QUALITIES.map((quality) => ({ quality, width: narrowest })),
  ];
}

function draw(
  document: Document,
  image: CanvasImageSource,
  box: Box,
  { quality, width }: Attempt
): Promise<Blob | null> {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = Math.floor((width * 5) / 4);
  const context = canvas.getContext("2d");
  if (context === null) {
    return Promise.resolve(null);
  }
  // a transparent original would turn black as JPEG
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingQuality = "high";
  context.drawImage(
    image,
    box.x,
    box.y,
    box.width,
    box.height,
    0,
    0,
    canvas.width,
    canvas.height
  );
  return new Promise((resolve) => {
    canvas.toBlob(resolve, "image/jpeg", quality);
  });
}

/** The first attempt within the ceiling, or null; the next one is made only when this one is too heavy. */
async function fitting(
  document: Document,
  image: CanvasImageSource,
  box: Box,
  [attempt, ...others]: readonly Attempt[]
): Promise<Blob | null> {
  if (attempt === undefined) {
    return null;
  }
  const blob = await draw(document, image, box, attempt);
  return blob !== null && blob.size <= MAX_FILE_BYTES
    ? blob
    : fitting(document, image, box, others);
}

async function filesOf(
  document: Document,
  image: ImageBitmap,
  focus: EntryArtFocus
): Promise<Prepared> {
  const box = cropBox(image, focus);
  if (box.width < MIN_WIDTH || box.height < MIN_HEIGHT) {
    return { ok: false, problem: "too_small" };
  }
  const widest = Math.min(box.width, LARGE_WIDTHS[0]);
  const narrower = LARGE_WIDTHS.filter((width) => width < widest);
  const large = await fitting(
    document,
    image,
    box,
    attemptsOf([widest, ...narrower])
  );
  const small = large
    ? await fitting(document, image, box, attemptsOf([SMALL_WIDTH]))
    : null;
  return large && small
    ? { files: { large, small }, ok: true }
    : { ok: false, problem: "failed" };
}

export async function prepareEntryArt(
  document: Document,
  file: File,
  focus: EntryArtFocus
): Promise<Prepared> {
  if (!TYPES.has(file.type)) {
    return { ok: false, problem: "format" };
  }
  if (file.size > MAX_INPUT_BYTES) {
    return { ok: false, problem: "too_big" };
  }
  let image: ImageBitmap;
  try {
    image = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    return { ok: false, problem: "format" };
  }
  try {
    return await filesOf(document, image, focus);
  } catch {
    return { ok: false, problem: "failed" };
  } finally {
    image.close();
  }
}

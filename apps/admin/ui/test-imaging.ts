/**
 * The browser's imaging for the tests, with nothing to install: a "photo" is a file that says its own size,
 * `createImageBitmap` reads it, and the canvas records what was drawn and gives back a file of the weight the test
 * chooses.
 */

interface Drawn {
  /** The box of the source: x, y, width and height. */
  box: number[];
  height: number;
  quality: number;
  type: string;
  width: number;
}

export interface FakeImaging {
  /** The canvas has no 2d context. */
  blind: boolean;
  createImageBitmap: (file: Blob, options: unknown) => Promise<unknown>;
  decodes: unknown[];
  document: Document;
  drawn: Drawn[];
  fills: string[];
  /** Decoded pictures not yet closed. */
  open: number;
  unreadable: boolean;
  weigh: (drawn: Drawn) => number;
}

const SIZES = new WeakMap<Blob, { height: number; width: number }>();

export function photo(
  width: number,
  height: number,
  { bytes = 3, type = "image/jpeg" } = {}
): File {
  const file = new File([new Uint8Array(bytes)], "foto.jpg", { type });
  SIZES.set(file, { height, width });
  return file;
}

function canvasOf(imaging: FakeImaging): HTMLCanvasElement {
  let box: number[] = [];
  const context = {
    drawImage: (_image: unknown, ...area: number[]) => {
      box = area.slice(0, 4);
    },
    fillRect: () => {
      imaging.fills.push(context.fillStyle);
    },
    fillStyle: "",
    imageSmoothingQuality: "low",
  };
  const surface = {
    getContext: () => (imaging.blind ? null : context),
    height: 0,
    toBlob: (done: (blob: Blob) => void, type: string, quality: number) => {
      const drawn = {
        box,
        height: surface.height,
        quality,
        type,
        width: surface.width,
      };
      imaging.drawn.push(drawn);
      done(new Blob([new Uint8Array(imaging.weigh(drawn))], { type }));
    },
    width: 0,
  };
  return surface as unknown as HTMLCanvasElement;
}

export function fakeImaging(): FakeImaging {
  const imaging: FakeImaging = {
    blind: false,
    createImageBitmap: (file, options) => {
      imaging.decodes.push(options);
      const size = SIZES.get(file);
      if (imaging.unreadable || !size) {
        return Promise.reject(new Error("the source image cannot be decoded"));
      }
      imaging.open += 1;
      return Promise.resolve({
        ...size,
        close: () => {
          imaging.open -= 1;
        },
      });
    },
    decodes: [],
    document: {
      createElement: () => canvasOf(imaging),
    } as unknown as Document,
    drawn: [],
    fills: [],
    open: 0,
    unreadable: false,
    weigh: () => 100,
  };
  return imaging;
}

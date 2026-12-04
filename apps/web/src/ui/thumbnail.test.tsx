// @vitest-environment happy-dom
import { act, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Thumbnail } from "./thumbnail";

class FakeImage {
  static created: FakeImage[] = [];
  src = "";
  private fail: (reason: Error) => void = () => undefined;
  private finish: () => void = () => undefined;
  private readonly decoding = new Promise<void>((resolve, reject) => {
    this.finish = resolve;
    this.fail = reject;
  });

  constructor() {
    FakeImage.created.push(this);
  }

  decode() {
    return this.decoding;
  }

  async decodes() {
    await act(async () => {
      this.finish();
      await this.decoding;
    });
  }

  async rejects() {
    await act(async () => {
      this.fail(new Error("decode"));
      await this.decoding.catch(() => undefined);
    });
  }
}

function probeFor(src: string) {
  const probe = FakeImage.created.find((candidate) => candidate.src === src);
  if (!probe) {
    throw new Error(`sem sonda para ${src}`);
  }
  return probe;
}

function box(container: HTMLElement) {
  const element = container.querySelector("[data-thumbnail]");
  if (!(element instanceof HTMLElement)) {
    throw new Error("sem caixa da miniatura");
  }
  return element;
}

function pictureOf(container: HTMLElement) {
  return container.querySelector("img");
}

const A = "/media/a.webp";
const B = "/media/b.webp";

function thumbnail(src: string | null, marker = "CA") {
  return <Thumbnail marker={marker} size={40} src={src} />;
}

const mounted: (() => void)[] = [];

function render(element: ReactElement) {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  act(() => {
    root.render(element);
  });
  mounted.push(() => {
    act(() => root.unmount());
    container.remove();
  });
  return {
    container,
    rerender(next: ReactElement) {
      act(() => {
        root.render(next);
      });
    },
  };
}

beforeEach(() => {
  FakeImage.created = [];
  vi.stubGlobal("Image", FakeImage);
});

afterEach(() => {
  for (const unmount of mounted.splice(0)) {
    unmount();
  }
  vi.unstubAllGlobals();
});

describe("Thumbnail: a foto decodificada entra por cima do marcador", () => {
  it("TH-1: com src, o marcador é a base e a foto só ganha data-loaded depois de decodificar", async () => {
    const { container } = render(thumbnail(A));

    expect(box(container).dataset.thumbnail).toBe("marker");
    expect(box(container).textContent).toBe("CA");
    const picture = pictureOf(container);
    expect(picture?.getAttribute("alt")).toBe("");
    expect(picture?.getAttribute("src")).toBe(A);
    expect(picture?.hasAttribute("data-loaded")).toBe(false);
    expect(FakeImage.created).toHaveLength(1);
    expect(probeFor(A).src).toBe(A);

    await probeFor(A).decodes();

    expect(box(container).dataset.thumbnail).toBe("photo");
    expect(pictureOf(container)?.getAttribute("data-loaded")).toBe("");
  });

  it("TH-1: sem src só há o marcador, sem img e sem criar Image", () => {
    const { container } = render(thumbnail(null));

    expect(box(container).dataset.thumbnail).toBe("marker");
    expect(box(container).textContent).toBe("CA");
    expect(pictureOf(container)).toBeNull();
    expect(FakeImage.created).toHaveLength(0);
  });
});

describe("Thumbnail: foto que não decodifica", () => {
  it("TH-2: deixa o marcador, sem img, sem texto de erro e sem ícone, e não tenta de novo com o mesmo src", async () => {
    const { container, rerender } = render(thumbnail(A));

    await probeFor(A).rejects();

    expect(box(container).dataset.thumbnail).toBe("marker");
    expect(pictureOf(container)).toBeNull();
    expect(box(container).textContent).toBe("CA");
    expect(container.querySelector("svg")).toBeNull();
    expect(box(container).getAttribute("aria-hidden")).toBe("true");

    rerender(thumbnail(A, "CB"));

    expect(box(container).textContent).toBe("CB");
    expect(pictureOf(container)).toBeNull();
    expect(FakeImage.created).toHaveLength(1);
  });

  it("TH-4: depois da falha de A, trocar para B tenta B e mostra a foto dela", async () => {
    const { container, rerender } = render(thumbnail(A));
    await probeFor(A).rejects();

    rerender(thumbnail(B));

    expect(FakeImage.created).toHaveLength(2);
    expect(pictureOf(container)?.getAttribute("src")).toBe(B);
    expect(box(container).dataset.thumbnail).toBe("marker");

    await probeFor(B).decodes();

    expect(box(container).dataset.thumbnail).toBe("photo");
    expect(pictureOf(container)?.getAttribute("src")).toBe(B);
    expect(pictureOf(container)?.getAttribute("data-loaded")).toBe("");
  });
});

describe("Thumbnail: o src muda enquanto a foto antiga ainda decodifica", () => {
  it("TH-3: A decodifica depois da troca para B e não vira a foto da caixa", async () => {
    const { container, rerender } = render(thumbnail(A));
    rerender(thumbnail(B));
    expect(FakeImage.created).toHaveLength(2);

    await probeFor(A).decodes();

    expect(box(container).dataset.thumbnail).toBe("marker");
    expect(pictureOf(container)?.getAttribute("src")).toBe(B);
    expect(pictureOf(container)?.hasAttribute("data-loaded")).toBe(false);

    await probeFor(B).decodes();

    expect(box(container).dataset.thumbnail).toBe("photo");
    expect(pictureOf(container)?.getAttribute("src")).toBe(B);
    expect(pictureOf(container)?.getAttribute("data-loaded")).toBe("");
  });

  it("TH-3: B decodifica primeiro e a decodificação tardia de A não tira a caixa de B", async () => {
    const { container, rerender } = render(thumbnail(A));
    rerender(thumbnail(B));

    await probeFor(B).decodes();
    expect(box(container).dataset.thumbnail).toBe("photo");

    await probeFor(A).decodes();

    expect(box(container).dataset.thumbnail).toBe("photo");
    expect(pictureOf(container)?.getAttribute("src")).toBe(B);
    expect(pictureOf(container)?.getAttribute("data-loaded")).toBe("");
  });

  it("TH-3: a falha tardia de A não marca nada como quebrado: voltar para A tenta a foto de novo", async () => {
    const { container, rerender } = render(thumbnail(A));
    rerender(thumbnail(B));
    await probeFor(B).decodes();

    await probeFor(A).rejects();

    expect(box(container).dataset.thumbnail).toBe("photo");
    expect(pictureOf(container)?.getAttribute("src")).toBe(B);

    rerender(thumbnail(A));

    expect(pictureOf(container)?.getAttribute("src")).toBe(A);
    expect(FakeImage.created).toHaveLength(3);
  });

  it("TH-3: com A já decodificada, a troca para B volta ao marcador até B decodificar", async () => {
    const { container, rerender } = render(thumbnail(A));
    await probeFor(A).decodes();
    expect(box(container).dataset.thumbnail).toBe("photo");

    rerender(thumbnail(B));

    expect(box(container).dataset.thumbnail).toBe("marker");
    expect(pictureOf(container)?.hasAttribute("data-loaded")).toBe(false);
    const [, probeB] = FakeImage.created;
    await probeB?.decodes();
    expect(box(container).dataset.thumbnail).toBe("photo");
  });
});

describe("Thumbnail: ambiente sem Image", () => {
  it("TH-5: não lança, fica no marcador e a img não ganha data-loaded", () => {
    vi.stubGlobal("Image", undefined);

    const { container } = render(thumbnail(A));

    expect(box(container).dataset.thumbnail).toBe("marker");
    expect(box(container).textContent).toBe("CA");
    expect(pictureOf(container)?.hasAttribute("data-loaded")).toBe(false);
  });
});
